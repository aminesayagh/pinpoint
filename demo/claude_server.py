"""Demo: passes Pinpoint's prompt to the `claude` command (Haiku) and sends its answer back.

    python3 demo/claude_server.py

For this computer only: `claude` runs on the plan of whoever is signed in here.
ponytail: one prompt in, one text out. Going public needs a Claude API key, sign-in and limits.
"""
import json
import os
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 8788
EXTENSION = "chrome-extension://feekbabdgfcjkmpcknlnfdhgncefojdh"
LONGEST = 100_000  # bytes
COMMAND = ["claude", "-p", "--model", "claude-haiku-5-5", "--effort", "low",
           "--system-prompt", "You answer inside Pinpoint, a website review tool. Plain text, short.",
           # Only the prompt: no tools, personal rules, plugins or saved session.
           "--tools", "", "--safe-mode", "--strict-mcp-config", "--no-session-persistence"]
# With an API key in its environment, the command would bill the key instead of the plan.
ENV = {k: v for k, v in os.environ.items() if not k.startswith("ANTHROPIC_")}


def ask(prompt: str) -> str:
    # The prompt goes through stdin: as an argument, "--something" would be read as an option.
    with tempfile.TemporaryDirectory() as empty:
        run = subprocess.run(COMMAND, input=prompt, capture_output=True, text=True,
                             cwd=empty, env=ENV, timeout=60)
    if run.returncode or not run.stdout.strip():
        raise RuntimeError((run.stdout + run.stderr).strip()[-300:] or "no answer")
    return run.stdout.strip()


class Handler(BaseHTTPRequestHandler):
    def send(self, status: int, body: dict | None = None):
        data = json.dumps(body).encode() if body else b""
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", EXTENSION)
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send(204)

    def do_POST(self):
        # Pinpoint only: a website open in the same browser gets nothing.
        if self.headers.get("Origin") != EXTENSION:
            return self.send(403, {"error": "Only Pinpoint can ask."})
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= LONGEST:
                return self.send(413, {"error": "Empty or too long."})
            prompt = json.loads(self.rfile.read(size))["prompt"]
            if not isinstance(prompt, str) or not prompt.strip():
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.send(400, {"error": "Send a prompt."})
        try:
            self.send(200, {"answer": ask(prompt)})
        except subprocess.TimeoutExpired:
            self.send(504, {"error": "No answer after 60 seconds."})
        except (RuntimeError, OSError) as e:
            self.send(502, {"error": str(e)})


if __name__ == "__main__":
    print(f"Claude server ready on http://127.0.0.1:{PORT}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
