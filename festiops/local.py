"""Start and stop the local API, deterministic worker, and Vite together."""

import argparse
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
from time import monotonic, sleep
from urllib.error import URLError
from urllib.request import urlopen


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-port", type=int, default=8000)
    parser.add_argument("--frontend-port", type=int, default=5173)
    args = parser.parse_args()
    if args.api_port == args.frontend_port or not all(1 <= port <= 65535 for port in (args.api_port, args.frontend_port)):
        parser.error("Choose two distinct ports between 1 and 65535")
    api_url = f"http://127.0.0.1:{args.api_port}"
    root = Path(__file__).resolve().parent.parent
    frontend = root / "frontend"
    vite = frontend / "node_modules" / "vite" / "bin" / "vite.js"
    node = shutil.which("node")
    if not node or not vite.is_file():
        print("Install Node and run npm ci from frontend first.", file=sys.stderr)
        return 1
    for port in (args.api_port, args.frontend_port):
        with socket.socket() as listener:
            try:
                listener.bind(("127.0.0.1", port))
            except OSError:
                print(f"Port {port} is unavailable. Stop its current server and retry.", file=sys.stderr)
                return 1

    env = {**os.environ, "FESTIOPS_API_URL": api_url}
    commands = (
        ("API", [sys.executable, "-m", "uvicorn", "festiops.api:create_app", "--factory",
                 "--host", "127.0.0.1", "--port", str(args.api_port)], root),
        ("Worker", [sys.executable, "-m", "festiops.worker"], root),
        ("Frontend", [node, str(vite), "--host", "127.0.0.1", "--port", str(args.frontend_port), "--strictPort"], frontend),
    )
    processes: list[tuple[str, subprocess.Popen]] = []
    windows = os.name == "nt"
    if windows:
        signal.signal(signal.SIGBREAK, signal.default_int_handler)
    options = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if windows else {"start_new_session": True}
    try:
        for name, command, directory in commands:
            process = subprocess.Popen(command, cwd=directory, env=env, **options)
            processes.append((name, process))
            if name == "API":
                print("Waiting for the local API...", flush=True)
                deadline = monotonic() + 30
                while True:
                    if process.poll() is not None:
                        raise OSError(f"API exited during startup ({process.returncode})")
                    try:
                        with urlopen(f"{api_url}/ready", timeout=1) as response:
                            if response.status == 200:
                                break
                    except (URLError, TimeoutError):
                        pass
                    if monotonic() >= deadline:
                        raise OSError("API did not become ready within 30 seconds")
                    sleep(0.2)
        print(f"FestiOps: http://localhost:{args.frontend_port}/ | Dashboard: http://localhost:{args.frontend_port}/demo", flush=True)
        print("Press Ctrl+C to stop all three services.", flush=True)
        while True:
            for name, process in processes:
                if process.poll() is not None:
                    print(f"{name} exited ({process.returncode}). Stopping the other services.", flush=True)
                    return 1
            sleep(0.25)
    except KeyboardInterrupt:
        return 0
    except OSError as error:
        print(f"Could not start FestiOps: {error}", file=sys.stderr)
        return 1
    finally:
        # Ignore a second Ctrl+C while the child processes are being shut down.
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        print("Stopping FestiOps...", flush=True)
        for _, process in reversed(processes):
            if process.poll() is None:
                try:
                    if windows:
                        process.send_signal(signal.CTRL_BREAK_EVENT)
                    else:
                        os.killpg(process.pid, signal.SIGTERM)
                except OSError:
                    process.terminate()
        for _, process in reversed(processes):
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                if windows:
                    subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
                else:
                    os.killpg(process.pid, signal.SIGKILL)
                process.wait()
        print("FestiOps stopped.", flush=True)


if __name__ == "__main__":
    raise SystemExit(main())
