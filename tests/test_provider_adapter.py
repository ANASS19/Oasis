import json
import time
import threading
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import server


class Recorder(BaseHTTPRequestHandler):
    payload = None
    auth = None

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        type(self).payload = json.loads(self.rfile.read(length))
        type(self).auth = self.headers.get("Authorization")
        events = [
            {"choices": [{"delta": {"content": "ok"}}]},
            {"choices": [], "usage": {"prompt_tokens": 12, "completion_tokens": 2}},
        ]
        body = ("".join("data: " + json.dumps(event) + "\n\n" for event in events) + "data: [DONE]\n\n").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


class ProviderAdapterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = ThreadingHTTPServer(("127.0.0.1", 0), Recorder)
        cls.thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.http.server_port}/v1"

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()

    def test_chat_auth_tools_and_image_payload(self):
        result, usage = server.openai_compatible(
            {"base_url": self.base, "api_key": "test-secret"}, "vision-model",
            [{"role": "system", "content": "system"}, {"role": "user", "content": "describe"}],
            [{"mime": "image/png", "base64": "aW1hZ2U="}], 8192,
        )
        self.assertEqual(result["message"]["content"], "ok")
        self.assertEqual(usage["output_tokens"], 2)
        self.assertEqual(Recorder.auth, "Bearer test-secret")
        self.assertEqual(Recorder.payload["messages"][-1]["content"][1]["type"], "image_url")
        self.assertTrue(Recorder.payload["tools"])

    def test_refuses_remote_plain_http(self):
        with self.assertRaisesRegex(ValueError, "HTTPS"):
            server.openai_compatible({"base_url": "http://api.example.test/v1", "api_key": "x"}, "m", [], [], 8192)

    def test_agent_passes_image_attachment_to_selected_model(self):
        captured = {}

        def fake_continue(model, history, think, embedding_model, created, tool_log, num_ctx, provider, images, request_id):
            captured["model"] = model
            captured["provider"] = provider
            captured["images"] = images
            return {"reply": "image received", "files": [], "tool_log": [], "done": True}

        attachment = {"name": "pixel.png", "mime": "image/png", "base64": "aW1hZ2U="}
        with patch.object(server, "continue_agent", side_effect=fake_continue):
            reply = server.agent_turn("vision-id", [{"role": "user", "content": "What is this?"}], [attachment], provider={"type": "openai-compatible", "base_url": self.base})
        self.assertEqual(reply["reply"], "image received")
        self.assertEqual(captured["images"], [attachment])
        self.assertEqual(captured["provider"]["type"], "openai-compatible")

    def test_converts_tool_results_for_compatible_chat(self):
        server.openai_compatible({"base_url": self.base}, "m", [
            {"role": "assistant", "content": "", "tool_calls": [{"id": "call-1", "type": "function", "function": {"name": "list_files", "arguments": "{}"}}]},
            {"role": "tool", "tool_call_id": "call-1", "content": "[]"},
        ], [], 8192)
        self.assertEqual(Recorder.payload["messages"][-1]["tool_call_id"], "call-1")

    def test_ollama_stream_reports_live_text_and_final_usage(self):
        class FakeResponse:
            def __enter__(self): return self
            def __exit__(self, *_): pass
            def __iter__(self):
                return iter([
                    json.dumps({"message": {"role": "assistant", "content": "hello "}, "done": False}).encode() + b"\n",
                    json.dumps({"message": {"role": "assistant", "content": "there"}, "done": True, "prompt_eval_count": 9, "eval_count": 3, "eval_duration": 1_000_000_000, "load_duration": 250_000_000}).encode() + b"\n",
                ])

        server.metrics_start("api-model", "openai-compatible")
        with patch.object(server.urllib.request, "urlopen", return_value=FakeResponse()):
            reply, usage = server.ollama_chat_stream({"model": "qwen", "messages": []})
        metrics = server.metrics_finish()
        self.assertEqual(reply["message"]["content"], "hello there")
        self.assertEqual(usage["output_tokens"], 3)
        self.assertEqual(metrics["generated_tokens"], 3)
        self.assertEqual(metrics["prompt_tokens"], 9)
        self.assertEqual(metrics["load_seconds"], 0.25)

    def test_live_metrics_estimate_token_rate_without_provider_usage(self):
        server.metrics_start("api-model", "openai-compatible")
        server.metrics_prompt([{"role": "user", "content": "Count this prompt."}])
        server.metrics_chunk("A short streaming response.")
        metrics = server.metrics_finish()
        self.assertGreater(metrics["generated_tokens"], 0)
        self.assertGreater(metrics["prompt_tokens"], 0)
        self.assertGreater(metrics["tokens_per_second"], 0)
        self.assertIsNone(metrics["compute_tflops_estimate"])

    def test_stop_closes_the_active_stream_and_marks_request_cancelled(self):
        request_id = "stop-test-request"

        class FakeResponse:
            closed = False
            def close(self): self.closed = True

        response = FakeResponse()
        server.metrics_start("api-model", "openai-compatible", request_id)
        server.register_response(request_id, response)
        self.assertTrue(server.stop_generation(request_id))
        self.assertTrue(response.closed)
        self.assertTrue(server.cancelled(request_id))
        server.unregister_response(request_id)
        self.assertTrue(server.metrics_finish()["stopped"])

    def test_stop_endpoint_interrupts_an_active_compatible_stream(self):
        class SlowProvider(BaseHTTPRequestHandler):
            def do_POST(self):
                self.rfile.read(int(self.headers.get("Content-Length", 0)))
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                try:
                    for _ in range(100):
                        self.wfile.write(b'data: {"choices":[{"delta":{"content":" token"}}]}\n\n')
                        self.wfile.flush()
                        time.sleep(0.04)
                except OSError:
                    pass

            def log_message(self, *_): pass

        provider_http = ThreadingHTTPServer(("127.0.0.1", 0), SlowProvider)
        oasis_http = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        for http in (provider_http, oasis_http):
            threading.Thread(target=http.serve_forever, daemon=True).start()
        request_id = "http-stop-integration"
        chat_result = {}

        def chat_request():
            payload = {"model": "slow-test", "provider": {"type": "openai-compatible", "base_url": f"http://127.0.0.1:{provider_http.server_port}/v1"}, "request_id": request_id, "messages": [{"role": "user", "content": "write a long answer"}], "num_ctx": 4096}
            req = urllib.request.Request(f"http://127.0.0.1:{oasis_http.server_port}/api/chat", data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(req, timeout=8) as response:
                    chat_result["status"] = response.status
            except urllib.error.HTTPError as exc:
                chat_result["status"] = exc.code
                chat_result["body"] = json.loads(exc.read())

        worker = threading.Thread(target=chat_request, daemon=True)
        worker.start()
        deadline = time.time() + 4
        while time.time() < deadline:
            progress = server.metrics_snapshot()
            if progress.get("request_id") == request_id and progress.get("generated_tokens", 0) > 0:
                break
            time.sleep(0.04)
        stop_req = urllib.request.Request(f"http://127.0.0.1:{oasis_http.server_port}/api/stop", data=json.dumps({"request_id": request_id}).encode(), headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(stop_req, timeout=3) as response:
            self.assertTrue(json.loads(response.read())["stopped"])
        worker.join(timeout=4)
        for http in (provider_http, oasis_http):
            http.shutdown()
            http.server_close()
        self.assertFalse(worker.is_alive(), "Stopped chat request did not return promptly.")
        self.assertEqual(chat_result["status"], 409)
        self.assertTrue(chat_result["body"]["stopped"])


if __name__ == "__main__":
    unittest.main()
