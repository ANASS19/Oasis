import json
import threading
import unittest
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
        body = json.dumps({"choices": [{"message": {"role": "assistant", "content": "ok"}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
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
        result = server.openai_compatible(
            {"base_url": self.base, "api_key": "test-secret"}, "vision-model",
            [{"role": "system", "content": "system"}, {"role": "user", "content": "describe"}],
            [{"mime": "image/png", "base64": "aW1hZ2U="}], 8192,
        )
        self.assertEqual(result["message"]["content"], "ok")
        self.assertEqual(Recorder.auth, "Bearer test-secret")
        self.assertEqual(Recorder.payload["messages"][-1]["content"][1]["type"], "image_url")
        self.assertTrue(Recorder.payload["tools"])

    def test_refuses_remote_plain_http(self):
        with self.assertRaisesRegex(ValueError, "HTTPS"):
            server.openai_compatible({"base_url": "http://api.example.test/v1", "api_key": "x"}, "m", [], [], 8192)

    def test_agent_passes_image_attachment_to_selected_model(self):
        captured = {}

        def fake_continue(model, history, think, embedding_model, created, tool_log, num_ctx, provider, images):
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


if __name__ == "__main__":
    unittest.main()
