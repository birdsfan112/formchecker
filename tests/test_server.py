"""
Tests for server.py - the local server must hand out the app and nothing else.

Run:  py -m unittest tests/test_server.py      (standard library only; also runs under pytest)

Each test starts the real request handler on a throw-away port on 127.0.0.1, pointed at
a temporary folder that contains a fake app page AND fake secrets. No real certificate,
key or port from a normal run is touched.
"""
import http.client
import os
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402

SECRET = b"TOP-SECRET-SENTINEL"


class ServerTestCase(unittest.TestCase):
    use_tls = False

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="formcheck-server-test-")
        os.makedirs(os.path.join(cls.tmp, "vendor", "mediapipe-pose"))
        os.makedirs(os.path.join(cls.tmp, ".git"))
        with open(os.path.join(cls.tmp, "index.html"), "wb") as f:
            f.write(b"<!DOCTYPE html><title>FormCheck</title>")
        with open(os.path.join(cls.tmp, "vendor", "mediapipe-pose", "pose.js"), "wb") as f:
            f.write(b"/* pose */")
        with open(os.path.join(cls.tmp, "vendor", "mediapipe-pose", "pose_solution_simd_wasm_bin.wasm"), "wb") as f:
            f.write(b"\0asm")
        # Things that must never be served:
        for rel in ("key.pem", "cert.pem", "server.py", "roadmap.md", ".env", ".git/config",
                    "vendor/mediapipe-pose/notes.txt", "vendor/secret.txt"):
            with open(os.path.join(cls.tmp, *rel.split("/")), "wb") as f:
                f.write(SECRET)

        cls._saved = (server.SCRIPT_DIR, server.CERT_FILE, server.KEY_FILE)
        server.SCRIPT_DIR = cls.tmp
        cls.httpd = server.QuietServer(("127.0.0.1", 0), server.FormCheckHandler)
        if cls.use_tls:
            cls.certdir = tempfile.mkdtemp(prefix="formcheck-cert-test-")
            server.CERT_FILE = os.path.join(cls.certdir, "cert.pem")
            server.KEY_FILE = os.path.join(cls.certdir, "key.pem")
            if not server.ensure_cert("127.0.0.1"):
                cls.tearDownClass()
                raise unittest.SkipTest("no way to make a test certificate on this machine")
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.minimum_version = ssl.TLSVersion.TLSv1_2
            ctx.load_cert_chain(server.CERT_FILE, server.KEY_FILE)
            cls.httpd.socket = ctx.wrap_socket(cls.httpd.socket, server_side=True, do_handshake_on_connect=False)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "thread", None):
            cls.httpd.shutdown()
            cls.thread.join(timeout=5)
        cls.httpd.server_close()
        server.SCRIPT_DIR, server.CERT_FILE, server.KEY_FILE = cls._saved
        shutil.rmtree(cls.tmp, ignore_errors=True)
        if getattr(cls, "certdir", None):
            shutil.rmtree(cls.certdir, ignore_errors=True)

    def request(self, method, path):
        if self.use_tls:
            ctx = ssl.create_default_context(cafile=server.CERT_FILE)   # trust only our own test cert
            conn = http.client.HTTPSConnection("127.0.0.1", self.port, timeout=10, context=ctx)
        else:
            conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            conn.request(method, path)
            res = conn.getresponse()
            return res.status, dict((k.lower(), v) for k, v in res.getheaders()), res.read()
        finally:
            conn.close()


class AllowListTests(ServerTestCase):
    def test_serves_the_app_page(self):
        for path in ("/", "/index.html", "/index.html?v=7", "/?v=7"):
            status, headers, body = self.request("GET", path)
            self.assertEqual(status, 200, path)
            self.assertIn(b"FormCheck", body)
            self.assertEqual(headers["content-type"], "text/html; charset=utf-8")
            self.assertEqual(headers["cache-control"], "no-store")   # edits show up without a hard refresh

    def test_serves_the_pose_model_with_the_right_types(self):
        status, headers, body = self.request("GET", "/vendor/mediapipe-pose/pose.js")
        self.assertEqual((status, body), (200, b"/* pose */"))
        self.assertTrue(headers["content-type"].startswith("text/javascript"))
        status, headers, _ = self.request("GET", "/vendor/mediapipe-pose/pose_solution_simd_wasm_bin.wasm")
        self.assertEqual(status, 200)
        self.assertEqual(headers["content-type"], "application/wasm")

    def test_everything_else_is_a_404_and_leaks_nothing(self):
        paths = [
            "/key.pem", "/cert.pem", "/server.py", "/roadmap.md", "/.env", "/.git/config", "/.git/",
            "/vendor/", "/vendor/mediapipe-pose/", "/vendor/mediapipe-pose/notes.txt", "/vendor/secret.txt",
            "/../key.pem", "/..%2fkey.pem", "/%2e%2e/key.pem", "/index.html/../key.pem",
            "/vendor/mediapipe-pose/../../key.pem", "/vendor/mediapipe-pose/..%2f..%2fkey.pem",
            "/vendor/mediapipe-pose/%2e%2e/secret.txt", "//key.pem", "/./key.pem", "/KEY.PEM",
            "/key.pem?x=/index.html", "/index.html%00.pem", "\\key.pem", "/vendor\\..\\key.pem",
            "/C:/Windows/win.ini", "/tests.js", "/nope",
        ]
        for path in paths:
            status, _, body = self.request("GET", path)
            self.assertEqual(status, 404, path)
            self.assertNotIn(SECRET, body, path)

    def test_no_directory_listing(self):
        status, _, body = self.request("GET", "/vendor/mediapipe-pose/")
        self.assertEqual(status, 404)
        self.assertNotIn(b"pose.js", body)

    def test_only_get_and_head(self):
        for method in ("POST", "PUT", "DELETE", "PATCH", "OPTIONS"):
            status, _, body = self.request(method, "/index.html")
            self.assertEqual(status, 405, method)
            self.assertNotIn(b"FormCheck</title>", body)

    def test_head_has_headers_but_no_body(self):
        status, headers, body = self.request("HEAD", "/index.html")
        self.assertEqual((status, body), (200, b""))
        self.assertGreater(int(headers["content-length"]), 0)

    def test_security_headers_on_every_answer(self):
        for path in ("/", "/key.pem", "/vendor/mediapipe-pose/pose.js"):
            _, headers, _ = self.request("GET", path)
            self.assertEqual(headers["x-content-type-options"], "nosniff", path)
            self.assertEqual(headers["x-frame-options"], "DENY", path)
            self.assertEqual(headers["referrer-policy"], "no-referrer", path)
            self.assertIn("frame-ancestors 'none'", headers["content-security-policy"], path)
            self.assertIn("microphone=()", headers["permissions-policy"], path)
            self.assertNotIn("Python", headers.get("server", ""), path)   # do not advertise versions

    def test_allow_list_matches_the_vendored_files(self):
        real = os.path.join(os.path.dirname(os.path.abspath(server.__file__)), "vendor", "mediapipe-pose")
        on_disk = {n for n in os.listdir(real) if n not in ("SHA256SUMS", "README.md")}
        listed = {p.rsplit("/", 1)[1] for p in server.ALLOWED_FILES if p.startswith("/vendor/")}
        self.assertEqual(listed, on_disk)

    def test_laptop_mode_listens_on_this_computer_only(self):
        src = open(server.__file__.replace(".pyc", ".py"), encoding="utf-8").read()
        self.assertIn('QuietServer(("127.0.0.1", port), FormCheckHandler)', src)
        self.assertEqual(src.count('"0.0.0.0"'), 1)   # only phone mode listens on the network


class OneDeviceCannotTieItUpTests(ServerTestCase):
    def _connect(self):
        return socket.create_connection(("127.0.0.1", self.port), timeout=5)

    def _hung_up(self, sock, within):
        """True if the server closes the connection within the given seconds."""
        sock.settimeout(within)
        try:
            return sock.recv(1) == b""
        except (ConnectionError, OSError) as e:
            return not isinstance(e, socket.timeout)

    def test_one_device_cannot_hold_unlimited_connections(self):
        held = [self._connect() for _ in range(server.MAX_PER_CLIENT)]
        try:
            time.sleep(0.3)                      # let the server count them
            extra = self._connect()
            self.assertTrue(self._hung_up(extra, 3), "the connection over the limit should be dropped at once")
            extra.close()
        finally:
            for s in held:
                s.close()
        # Once the device lets go, it is served normally again.
        deadline = time.time() + 5
        while True:
            try:
                status, _, _ = self.request("GET", "/")
                if status == 200:
                    break
            except (ConnectionError, http.client.HTTPException, OSError):
                pass
            self.assertLess(time.time(), deadline, "server did not recover after the connections closed")
            time.sleep(0.1)

    def test_a_request_that_dribbles_in_is_cut_off(self):
        saved = server.REQUEST_DEADLINE
        server.REQUEST_DEADLINE = 1
        try:
            s = self._connect()
            started = time.time()
            cut = False
            for ch in b"GET / HTTP/1.1":          # one byte at a time, never finishing the line
                try:
                    s.sendall(bytes([ch]))
                except OSError:
                    cut = True
                    break
                if self._hung_up(s, 0.3):
                    cut = True
                    break
            s.close()
            self.assertTrue(cut, "a request that never finishes must be cut off")
            self.assertLess(time.time() - started, 4, "and promptly")
        finally:
            server.REQUEST_DEADLINE = saved
        self.assertEqual(self.request("GET", "/")[0], 200)

    def test_start_bat_runs_from_its_own_folder(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        with open(os.path.join(root, "start.bat"), encoding="utf-8") as f:
            self.assertIn('cd /d "%~dp0"', f.read())


class HttpsTests(ServerTestCase):
    use_tls = True

    def test_https_serves_the_page_and_still_hides_the_key(self):
        status, _, body = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn(b"FormCheck", body)
        status, _, body = self.request("GET", "/key.pem")
        self.assertEqual(status, 404)
        self.assertNotIn(b"PRIVATE KEY", body)

    @unittest.skipUnless(os.name == "nt", "Windows file permissions")
    def test_the_private_key_is_readable_by_this_user_only(self):
        icacls = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "icacls.exe")
        out = subprocess.run([icacls, server.KEY_FILE], capture_output=True, text=True, check=True).stdout
        entries = [line.replace(server.KEY_FILE, "").strip() for line in out.splitlines() if ":(" in line]
        self.assertEqual(len(entries), 1, f"exactly one account should be listed, got: {entries}")
        self.assertIn(os.environ["USERNAME"].lower(), entries[0].lower())
        self.assertNotIn("(I)", entries[0], "no inherited permissions")
        with open(server.KEY_FILE, "rb") as f:   # and this user can still read it
            self.assertIn(b"PRIVATE KEY", f.read())

    def test_old_tls_versions_are_refused(self):
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        try:
            ctx.minimum_version = ssl.TLSVersion.TLSv1
            ctx.maximum_version = ssl.TLSVersion.TLSv1_1
        except (ValueError, ssl.SSLError):
            self.skipTest("this Python cannot even offer TLS 1.1")
        conn = http.client.HTTPSConnection("127.0.0.1", self.port, timeout=10, context=ctx)
        with self.assertRaises((ssl.SSLError, ConnectionError, OSError)):
            conn.request("GET", "/")
            conn.getresponse()
        conn.close()

    def test_a_silent_connection_does_not_block_other_people(self):
        import socket
        stalled = socket.create_connection(("127.0.0.1", self.port))   # connects, never speaks
        try:
            status, _, _ = self.request("GET", "/")
            self.assertEqual(status, 200)
        finally:
            stalled.close()


if __name__ == "__main__":
    unittest.main()
