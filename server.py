"""
FormCheck local server.

Serves the app to your own devices so the browser will allow camera access
(browsers only hand out the camera on HTTPS or on localhost).

    python server.py            Phone mode:  HTTPS on port 8443, reachable from your home network
    python server.py --local    Laptop mode: plain HTTP on port 8080, this computer only
    python server.py --local --port 3939    Laptop mode on another port (the browser tests use this)

Security notes
--------------
* The server hands out ONLY the files in ALLOWED_FILES below (the app page and the
  pose-model files). Everything else in this folder - the certificate's private key,
  the .git folder, docs, tests - gets a 404. It is an allow-list, so a new file is
  private until someone adds it here on purpose.
* Laptop mode listens on 127.0.0.1 only: other devices cannot reach it at all.
* Phone mode has to listen on the network (that is the point), so anyone on the same
  Wi-Fi can load the app page. They get the same public files that are on the
  project's website - never your camera, which stays in your own browser.
* Nothing is uploaded anywhere. Only GET and HEAD requests are answered.
* Phone mode uses a home-made certificate, so the phone cannot prove it is really
  talking to this laptop. Use it on your own Wi-Fi only. Away from home, use the
  project's website instead - it has a real certificate.
* One device cannot hold more than MAX_PER_CLIENT connections, and every request has
  REQUEST_DEADLINE seconds to finish, so a misbehaving device cannot tie the server up.
"""

import datetime
import http.server
import ipaddress
import os
import shutil
import socket
import ssl
import subprocess
import threading
import sys
import time

HTTPS_PORT = 8443
LOCAL_PORT = 8080
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
CERT_FILE = os.path.join(SCRIPT_DIR, "cert.pem")
KEY_FILE = os.path.join(SCRIPT_DIR, "key.pem")
CERT_MAX_AGE_DAYS = 330          # the certificate is valid for 365; renew before it runs out
MAX_PER_CLIENT = 24        # connections one device may hold at once (a browser uses about 6)
REQUEST_DEADLINE = 60      # seconds one request may take from start to finish

VENDOR = "vendor/mediapipe-pose/"

# URL path -> (file relative to this folder, content type, cache seconds)
ALLOWED_FILES = {
    "/": ("index.html", "text/html; charset=utf-8", 0),
    "/index.html": ("index.html", "text/html; charset=utf-8", 0),
}
for _name, _type in (
    ("pose.js", "text/javascript; charset=utf-8"),
    ("pose_solution_packed_assets_loader.js", "text/javascript; charset=utf-8"),
    ("pose_solution_simd_wasm_bin.js", "text/javascript; charset=utf-8"),
    ("pose_solution_wasm_bin.js", "text/javascript; charset=utf-8"),
    ("pose_solution_simd_wasm_bin.wasm", "application/wasm"),
    ("pose_solution_wasm_bin.wasm", "application/wasm"),
    ("pose_solution_packed_assets.data", "application/octet-stream"),
    ("pose_landmark_lite.tflite", "application/octet-stream"),
    ("pose_web.binarypb", "application/octet-stream"),
):
    ALLOWED_FILES["/" + VENDOR + _name] = (VENDOR + _name, _type, 86400)

SECURITY_HEADERS = (
    ("X-Content-Type-Options", "nosniff"),
    ("X-Frame-Options", "DENY"),
    ("Referrer-Policy", "no-referrer"),
    ("Cross-Origin-Opener-Policy", "same-origin"),
    ("Content-Security-Policy", "frame-ancestors 'none'"),
    ("Permissions-Policy", "camera=(self), microphone=(), geolocation=()"),
)


class FormCheckHandler(http.server.BaseHTTPRequestHandler):
    """Answers GET/HEAD for the allow-listed files. Nothing else."""

    server_version = "FormCheck"
    sys_version = ""
    timeout = 20                 # drop connections that go silent

    def setup(self):
        super().setup()
        # A whole request gets REQUEST_DEADLINE seconds. Without this, a device could
        # keep a connection open forever by sending one byte every few seconds.
        self._deadline = threading.Timer(REQUEST_DEADLINE, self._give_up)
        self._deadline.daemon = True
        self._deadline.start()

    def _give_up(self):
        try:
            self.connection.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    def finish(self):
        self._deadline.cancel()
        super().finish()

    def _respond(self, send_body):
        # Exact-match lookup: the URL is only ever used as a dictionary key, never
        # turned into a file path, so "../" tricks have nothing to work on.
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        entry = ALLOWED_FILES.get(path)
        if entry is None:
            self._plain(404, "Not found")
            return
        rel, content_type, max_age = entry
        try:
            with open(os.path.join(SCRIPT_DIR, *rel.split("/")), "rb") as f:
                body = f.read()
        except OSError:
            self._plain(404, "Not found")
            return
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", f"max-age={max_age}" if max_age else "no-store")
        for name, value in SECURITY_HEADERS:
            self.send_header(name, value)
        self.end_headers()
        if send_body:
            self.wfile.write(body)

    def _plain(self, status, text):
        body = text.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, value in SECURITY_HEADERS:
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        self._respond(send_body=True)

    def do_HEAD(self):
        self._respond(send_body=False)

    def _refuse(self):
        self._plain(405, "Method not allowed")

    do_POST = do_PUT = do_DELETE = do_PATCH = do_OPTIONS = _refuse

    def log_message(self, fmt, *args):
        # One short line per request; skip the model files to keep the window readable.
        if VENDOR not in str(args[0] if args else ""):
            super().log_message(fmt, *args)


class QuietServer(http.server.ThreadingHTTPServer):
    """One thread per connection; no stack traces for everyday network noise."""

    daemon_threads = True

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._count_lock = threading.Lock()
        self._open = {}          # device address -> connections open right now

    def process_request(self, request, client_address):
        device = client_address[0]
        with self._count_lock:
            allowed = self._open.get(device, 0) < MAX_PER_CLIENT
            if allowed:
                self._open[device] = self._open.get(device, 0) + 1
        if not allowed:
            self.shutdown_request(request)      # too many at once from one device: hang up
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._release(device)
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._release(client_address[0])

    def _release(self, device):
        with self._count_lock:
            left = self._open.get(device, 1) - 1
            if left > 0:
                self._open[device] = left
            else:
                self._open.pop(device, None)

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, OSError):
            # A device hung up, timed out, or turned down the home-made certificate
            # (ssl.SSLError is an OSError too). Normal - nothing to fix.
            return
        super().handle_error(request, client_address)


def get_local_ip():
    """This computer's address on the home network.

    Opening a UDP socket "towards" a public address makes the system pick the right
    network adapter. No data is actually sent.
    """
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def restrict_to_owner(path):
    """Make a file readable by the current user only. Returns True if that worked.

    On Windows a new file inherits its folder's permissions (often "every account on
    this computer may read it"), and os.chmod cannot change that. icacls, which is part
    of Windows, can: drop the inherited entries, then grant this user alone.
    """
    if os.name != "nt":
        try:
            os.chmod(path, 0o600)
            return True
        except OSError:
            return False
    user = os.environ.get("USERNAME", "")
    domain = os.environ.get("USERDOMAIN", "")
    icacls = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "icacls.exe")
    if not user or not os.path.isfile(icacls):
        return False
    account = f"{domain}\\{user}" if domain else user
    try:
        subprocess.run([icacls, path, "/inheritance:r", "/grant:r", f"{account}:F"],
                       check=True, capture_output=True, timeout=15)
        return True
    except (OSError, subprocess.SubprocessError):
        return False


def lock_down_key():
    if os.path.exists(KEY_FILE) and not restrict_to_owner(KEY_FILE):
        print("  Note: could not limit who can read key.pem. If other people have accounts")
        print("  on this computer, they could read the certificate's private key.")


def write_private_key(data):
    """Write the key, then make it readable by the current user only."""
    fd = os.open(KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    lock_down_key()


def generate_cert_python(local_ip):
    """Make a self-signed certificate with Python's cryptography library."""
    try:
        from cryptography import x509
        from cryptography.x509.oid import NameOID
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import rsa
    except ImportError:
        return False
    try:
        print("  Generating certificate with Python cryptography library...")
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "FormCheck Local Server")])
        now = datetime.datetime.now(datetime.timezone.utc)
        names = [x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]
        if local_ip != "127.0.0.1":
            names.append(x509.IPAddress(ipaddress.ip_address(local_ip)))
        cert = (
            x509.CertificateBuilder()
            .subject_name(subject)
            .issuer_name(issuer)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(minutes=5))
            .not_valid_after(now + datetime.timedelta(days=365))
            .add_extension(x509.SubjectAlternativeName(names), critical=False)
            .sign(key, hashes.SHA256())
        )
        write_private_key(key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.TraditionalOpenSSL,
            encryption_algorithm=serialization.NoEncryption(),
        ))
        with open(CERT_FILE, "wb") as f:
            f.write(cert.public_bytes(serialization.Encoding.PEM))
        print("  Certificate created.")
        return True
    except Exception as e:
        print(f"  Python cryptography error: {e}")
        return False


def generate_cert_openssl(local_ip):
    """Make a self-signed certificate with the openssl command-line tool."""
    try:
        # Use the installed OpenSSL only - never a program that happens to be sitting
        # in this folder or the folder the server was started from.
        openssl = shutil.which("openssl")
        here = {os.path.normcase(os.path.abspath(p)) for p in (SCRIPT_DIR, os.getcwd())}
        if not openssl or os.path.normcase(os.path.dirname(os.path.abspath(openssl))) in here:
            return False
        print("  Trying the OpenSSL command-line tool...")
        san = "subjectAltName=DNS:localhost,IP:127.0.0.1"
        if local_ip != "127.0.0.1":
            san += f",IP:{ipaddress.ip_address(local_ip)}"
        subprocess.run([
            openssl, "req", "-x509", "-newkey", "rsa:2048",
            "-keyout", KEY_FILE, "-out", CERT_FILE,
            "-days", "365", "-nodes",
            "-subj", "/CN=FormCheck Local Server",
            "-addext", san,
        ], check=True, capture_output=True)
        lock_down_key()
        print("  Certificate created.")
        return True
    except (FileNotFoundError, subprocess.CalledProcessError):
        return False


def offer_to_install_cryptography():
    """Ask before installing anything. Returns True if the package is now available."""
    print()
    print("  To make the HTTPS certificate, FormCheck needs the 'cryptography' Python")
    print("  package (from the official Python package index) or the OpenSSL tool.")
    try:
        answer = input("  Install 'cryptography' now? [y/N]: ").strip().lower()
    except EOFError:
        answer = ""
    if answer not in ("y", "yes"):
        return False
    result = subprocess.run([sys.executable, "-m", "pip", "install", "cryptography"],
                            capture_output=True, text=True, timeout=300)
    if result.returncode == 0:
        print("  Package installed.")
        return True
    print("  Install failed.")
    return False


def cert_is_fresh():
    if not (os.path.exists(CERT_FILE) and os.path.exists(KEY_FILE)):
        return False
    age_days = (time.time() - os.path.getmtime(CERT_FILE)) / 86400
    return age_days < CERT_MAX_AGE_DAYS


def ensure_cert(local_ip):
    if cert_is_fresh():
        print("  Using existing certificate.")
        lock_down_key()      # also tightens a key made by an older version of this script
        return True
    print("  Generating a self-signed certificate (one-time setup)...")
    if generate_cert_python(local_ip) or generate_cert_openssl(local_ip):
        return True
    if offer_to_install_cryptography() and generate_cert_python(local_ip):
        return True
    print()
    print("  ERROR: Could not create the HTTPS certificate.")
    print("  Fix: run   pip install cryptography   and start this again,")
    print("  or use laptop mode (option 1 in start.bat), which needs no certificate.")
    print()
    return False


def local_port():
    """--port N picks another port for laptop mode (1024-65535). Phone mode is fixed."""
    args = sys.argv[1:]
    if "--port" not in args:
        return LOCAL_PORT
    try:
        port = int(args[args.index("--port") + 1])
    except (IndexError, ValueError):
        port = 0
    if not 1024 <= port <= 65535:
        print("  --port needs a number from 1024 to 65535.")
        sys.exit(2)
    return port


def serve_local():
    port = local_port()
    server = QuietServer(("127.0.0.1", port), FormCheckHandler)
    print(f"  Open this on this computer:  http://localhost:{port}")
    print()
    print("  (Laptop mode: other devices cannot connect.)")
    return server


def serve_network():
    local_ip = get_local_ip()
    if not ensure_cert(local_ip):
        return None
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(CERT_FILE, KEY_FILE)
    server = QuietServer(("0.0.0.0", HTTPS_PORT), FormCheckHandler)
    # Handshake per connection (inside its own thread, with the handler's timeout),
    # so one stalled device cannot freeze the server for everyone else.
    server.socket = context.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
    print()
    print(f"  Laptop:  https://localhost:{HTTPS_PORT}")
    print(f"  Phone:   https://{local_ip}:{HTTPS_PORT}")
    print()
    print("  ----------------------------------------")
    print("  PHONE SETUP (first time):")
    print("  1. Phone and laptop on the same Wi-Fi")
    print(f"  2. On the phone, open: https://{local_ip}:{HTTPS_PORT}")
    print("  3. The browser warns about the home-made certificate. That is expected:")
    print("       iPhone Safari:  Show Details > visit this website")
    print("       Chrome:         Advanced > Proceed")
    print("  4. Allow camera access when asked")
    print("  ----------------------------------------")
    print()
    print("  Anyone on this Wi-Fi can load the app page while this window is open.")
    print("  Use this on your own Wi-Fi only, and close the window when you are done.")
    print("  Away from home, use the project's website instead (it has a real certificate).")
    return server


def main():
    print()
    print("  FormCheck - local server")
    print("  ========================")
    print()
    local_only = "--local" in sys.argv[1:]
    server = serve_local() if local_only else serve_network()
    if server is None:
        try:
            input("  Press Enter to close...")
        except EOFError:
            pass
        sys.exit(1)
    print()
    print("  Press Ctrl+C to stop.")
    print()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Server stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
