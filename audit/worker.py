"""One JSON request per process. Never fall back to native, unsandboxed R."""
import ctypes as c
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


LIMITS = dict(cpuSeconds=3, wallSeconds=7, addressBytes=384 << 20, fileBytes=65536,
              tmpBytes=8 << 20, openFiles=512, childProcesses=0)
R_HOME = "/usr/lib/R"
R_BIN = R_HOME + "/bin/exec/R"
ARCH = "/usr/lib/x86_64-linux-gnu"
# Only mount the shared libraries needed by R and its numeric packages.
LIBS = """libbz2.so.1.0 libc.so.6 libcom_err.so.2 libgcc_s.so.1 libgomp.so.1
libgssapi_krb5.so.2 libicudata.so.74 libicui18n.so.74 libicuuc.so.74
libk5crypto.so.3 libkeyutils.so.1 libkrb5.so.3 libkrb5support.so.0 liblzma.so.5
libm.so.6 libpcre2-8.so.0 libreadline.so.8 libresolv.so.2 libstdc++.so.6
libtinfo.so.6 libtirpc.so.3 libz.so.1""".split()
DENY = """socket socketpair connect bind listen accept accept4 clone clone3 fork
vfork unshare setns ptrace mount umount2 bpf keyctl add_key request_key
io_uring_setup io_uring_enter io_uring_register memfd_create""".split()
# utils checks for uname through /usr/bin/which at startup. Neither executable
# exists in this sandbox. Suppress this probe only during namespace loading.
PROFILE = """local({
  original <- base::Sys.which
  unlockBinding("Sys.which", baseenv())
  assign("Sys.which", function(names) structure(character(length(names)), names=names), baseenv())
  tryCatch(loadNamespace("utils"), finally={
    assign("Sys.which", original, baseenv())
    lockBinding("Sys.which", baseenv())
  })
  invisible(NULL)
})
"""


def runtime():
    default = Path.home() / ".local/share/adaptive-r"
    if Path("/mnt/d").is_dir() and "microsoft" in Path("/proc/version").read_text().lower():
        default = Path("/mnt/d/Adaptive-R-20270101")
    root = Path(os.environ.get("ARE_R_ROOT", default)) / "current"
    if not root.is_dir():
        raise RuntimeError("Missing R runtime. Run bash audit/prepare.sh on Ubuntu 24.04 amd64.")
    return root.resolve()


def digest(path):
    with open(path, "rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def filter_fd(stream):
    # Export a kernel seccomp filter for bwrap's target. No sockets or subprocesses.
    lib = c.CDLL("libseccomp.so.2")
    lib.seccomp_init.restype = c.c_void_p
    ctx = c.c_void_p(lib.seccomp_init(0x7fff0000))  # SCMP_ACT_ALLOW
    if not ctx:
        raise RuntimeError("Cannot initialize seccomp")
    try:
        for name in DENY:
            number = lib.seccomp_syscall_resolve_name(name.encode())
            if number < 0 or lib.seccomp_rule_add(ctx, 0x50001, number, 0):  # EPERM
                raise RuntimeError("Cannot secure syscall " + name)
        if lib.seccomp_export_bpf(ctx, stream.fileno()):
            raise RuntimeError("Cannot export seccomp policy")
    finally:
        lib.seccomp_release(ctx)
    stream.seek(0)
    return stream.fileno()


def execute(root, request):
    limits = LIMITS
    host = [ARCH + "/" + name for name in LIBS] + ["/lib64/ld-linux-x86-64.so.2"]
    mounts = [R_HOME, "/usr/share/R", "/etc/R", ARCH + "/blas/libblas.so.3",
              ARCH + "/lapack/liblapack.so.3", ARCH + "/libgfortran.so.5"]
    hashed = mounts[3:] + [R_BIN, R_HOME + "/lib/libR.so", R_HOME + "/modules/lapack.so"]
    hashed += [f"{R_HOME}/library/{p}/libs/{p}.so" for p in ("utils", "stats", "methods")]
    packages = {}
    for line in (root / "packages").read_text().splitlines():
        name, version, sha = line.split()
        packages[name] = dict(version=version, sha256=sha)
    env = dict(R_HOME=R_HOME, R_SHARE_DIR="/usr/share/R/share", R_DEFAULT_PACKAGES="utils,stats",
               R_PROFILE_USER="/input/init.R", R_REPOSITORIES="NULL",
               LD_LIBRARY_PATH=f"{R_HOME}/lib:{ARCH}/blas:{ARCH}/lapack:{ARCH}",
               OMP_NUM_THREADS="1", HOME="/tmp", TMPDIR="/tmp", TZ="UTC", LC_ALL="C")
    evidence = dict(packages=packages, kernel=os.uname().release, limits=limits,
                    isolation="bwrap --unshare-all --disable-userns, read-only input",
                    seccompDenied=DENY, variables=env, workerSha256=digest(__file__), profile=PROFILE,
                    runtimeSha256={p: digest(root / p.lstrip("/")) for p in hashed},
                    hostSha256={p: digest(p) for p in host + ["/usr/bin/bwrap", "/usr/bin/prlimit"]})
    with (tempfile.TemporaryDirectory(dir="/dev/shm") as folder,
          tempfile.TemporaryFile(dir="/dev/shm") as policy,
          tempfile.TemporaryFile(dir="/dev/shm") as out,
          tempfile.TemporaryFile(dir="/dev/shm") as err):
        (Path(folder) / "init.R").write_bytes(PROFILE.encode())
        for name, key in [("data.csv", "csv"), ("main.R", "script")]:
            (Path(folder) / name).write_bytes(request[key].encode())
        fd = filter_fd(policy)
        command = [
            "/usr/bin/prlimit", "--core=0", f"--cpu={limits['cpuSeconds']}",
            f"--as={limits['addressBytes']}", f"--fsize={limits['fileBytes']}",
            f"--nofile={limits['openFiles']}", "--", "/usr/bin/bwrap",
            "--unshare-all", "--unshare-user", "--disable-userns", "--new-session",
            "--die-with-parent", "--cap-drop", "ALL", "--uid", "65534", "--gid", "65534",
            "--clearenv", "--seccomp", str(fd), "--dir", "/dev", "--dev-bind", "/dev/null", "/dev/null",
            "--size", str(limits["tmpBytes"]), "--tmpfs", "/tmp", "--ro-bind", folder, "/input",
        ]
        for name, value in env.items():
            command.extend(["--setenv", name, value])
        for path in host:
            command.extend(["--ro-bind", path, path])
        for path in mounts:
            command.extend(["--ro-bind", str(root / path.lstrip("/")), path])
        command.extend(["--chdir", "/input", "--remount-ro", "/", R_BIN,
                        "--no-site-file", "--no-environ", "--no-restore", "--no-save", "--slave",
                        "--file=/input/main.R"])
        try:
            status = subprocess.run(command, env={}, stdin=subprocess.DEVNULL, stdout=out, stderr=err,
                                    pass_fds=(fd,), timeout=limits["wallSeconds"]).returncode
        except subprocess.TimeoutExpired:
            return dict(stdout="", stderr="R wall time limit exceeded", exit=124, environment=evidence)
        out.seek(0)
        err.seek(0)
        stdout, stderr = out.read(), err.read()
        if max(len(stdout), len(stderr)) >= limits["fileBytes"]:
            status, stderr = 125, b"R output limit reached"
        if status and not stderr:
            stderr = f"R sandbox stopped with exit {status}. Check resource limits.".encode()
        return dict(stdout=stdout.decode(errors="replace"), stderr=stderr.decode(errors="replace"),
                    exit=status, environment=evidence)


def check(root, *, full=False):
    """Exercise real sandbox boundaries. A setup failure must not count as a passing denial."""
    script = """stopifnot(getwd()=="/input", !file.exists("/etc/passwd"), !file.exists("/proc"),
              !file.exists("/mnt"), !file.exists("/bin/sh"), Sys.getenv("ARE_TEST_SECRET")=="",
              bindingIsLocked("Sys.which",baseenv()), median(c(1,2,3))==2)
cat(as.character(getRversion()), mean(read.csv("data.csv")$v))
"""
    os.environ["ARE_TEST_SECRET"] = "must not propagate"
    cases = [("read CSV", script, 0, "4.3.3 2")]
    if full:
        cases += [
            ("read-only CSV", 'writeLines("bad","/input/data.csv")', 1, "Read-only file system"),
            ("no network", 'socketConnection("127.0.0.1", port=12345, timeout=1)', 1, "internet routines cannot be loaded"),
            ("no shell", 'system("true",intern=TRUE)', 1, "Operation not permitted"),
            ("bounded output", 'cat(strrep("A",100000))', 125, "output limit"),
            ("bounded memory", "numeric(1e8)", 1, "cannot allocate"),
            ("bounded CPU", "repeat {}", 137, "exit 137"),
            ("bounded clock", "Sys.sleep(10)", 124, "wall time"),
        ]
    for name, code, status, expected in cases:
        result = execute(root, dict(csv="v\n1\n3\n", script=code))
        if result["exit"] != status or (status == 0 and (result["stdout"] != expected or result["stderr"])) or (
                status and expected not in result["stderr"]):
            raise SystemExit(f"{name} failed: exit {result['exit']} {result['stdout'][:120]} {result['stderr'][:300]}")
        print("PASS", name, flush=True)


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--check":
        return check(Path(sys.argv[2]).resolve())
    if sys.argv[1:] == ["--self-test"]:
        return check(runtime(), full=True)
    try:
        payload = sys.stdin.buffer.read((8 << 20) + 1)
        if len(payload) > 8 << 20:
            raise ValueError("Worker input exceeds 8 MiB")
        request = json.loads(payload)
        if not isinstance(request, dict) or not all(isinstance(request.get(k), str) for k in ("script", "csv")):
            raise ValueError("Expected script and csv strings")
        result = execute(runtime(), request)
    except (OSError, ValueError, RuntimeError) as exc:
        result = dict(stdout="", stderr=str(exc), exit=126, environment={})
    print(json.dumps(result, separators=(",", ":")))


if __name__ == "__main__":
    main()
