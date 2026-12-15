import os, json, hashlib, subprocess, pathlib, shutil, tempfile, tarfile

temporary = tempfile.TemporaryDirectory(prefix="sync-release-workflow-test-")
root = pathlib.Path(temporary.name)
repo = pathlib.Path(__file__).resolve().parent.parent
(root / "input").mkdir()
(root / "output").mkdir()
gate = json.loads(
    subprocess.check_output(
        [
            "node",
            "-e",
            "const y=require('yaml'),f=require('fs');const w=y.parse(f.readFileSync('.github/workflows/powersync-qualification.yml','utf8'));process.stdout.write(JSON.stringify({condition:w.jobs.publish.if,input:w.on.workflow_dispatch.inputs.publish,version:w.on.workflow_dispatch.inputs.version,needs:w.jobs.publish.needs}))",
        ],
        cwd=repo,
        text=True,
    )
)
assert "github.event_name == 'workflow_dispatch'" in gate["condition"]
assert "inputs.publish == true" in gate["condition"]
assert gate["input"]["type"] == "boolean" and gate["input"]["default"] is False
assert gate["version"]["type"] == "string" and gate["version"]["default"] == ""
assert set(gate["needs"]) == {
    "native-sync",
    "direct-local-no-wan",
    "durable-authority",
    "portable-desktop",
    "identity-consumer",
    "packaged-electron",
    "packaged-electron-windows",
    "packaged-electron-macos",
}
version = json.loads((repo / "packages/sync-foundation/package.json").read_text())["version"]

subprocess.run(
    ["node", "tools/pack-sdk.ts", str(root / "input")],
    cwd=repo,
    check=True,
    stdout=subprocess.DEVNULL,
)
sha = "d89e1f3c63ec9833349d609db2f53303c30f0a3d"
script = subprocess.check_output(
    [
        "node",
        "-e",
        "const y=require('yaml'),f=require('fs');process.stdout.write(y.parse(f.readFileSync('.github/workflows/powersync-qualification.yml','utf8')).jobs.publish.steps[2].run)",
    ],
    cwd=repo,
    text=True,
)
(root / "verify.sh").write_text(script)
(root / "bin").mkdir(exist_ok=True)
(root / "bin" / "gh").write_text(
    """#!/bin/bash\nset -eu\nif [[ "$1 $2" == "run download" ]]; then mkdir -p "$RUNNER_TEMP/qualified"; cp "$FIXTURE_DIR/"* "$RUNNER_TEMP/qualified/"; exit; fi\ncase "$*" in\n *"/actions/runs/124"*) cat "$FIXTURE_DIR/admission.json";;\n *"/actions/runs/125"*) cat "$FIXTURE_DIR/codeql.json";;\n *"/actions/runs/"*) cat "$FIXTURE_DIR/run.json";;\n *"/git/ref/heads/main"*) cat "$FIXTURE_DIR/main";;\n *"/check-runs"*) cat "$FIXTURE_DIR/checks.json";;\n *) exit 9;;\nesac\n"""
)
(root / "bin" / "gh").chmod(0o755)
gsha = shutil.which("gsha256sum")
(root / "bin" / "sha256sum").symlink_to(gsha) if gsha else None
(root / "bin" / "sleep").write_text("#!/bin/sh\nexit 0\n")
(root / "bin" / "sleep").chmod(0o755)
arc = next((root / "input").glob("*.tgz"))
with tarfile.open(arc, "r:gz") as archive:
    packed_manifest = json.load(archive.extractfile("package/package.json"))
for section in ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies"):
    assert "@agent-teams/sync-contracts" not in packed_manifest.get(section, {})
fixtures = root / "fixtures"
fixtures.mkdir(exist_ok=True)
shutil.copy(arc, fixtures / "sync-foundation.tgz")
run = {
    "path": ".github/workflows/powersync-qualification.yml",
    "event": "push",
    "head_branch": "main",
    "head_repository": {"full_name": "agent-teams-ai/sync-foundation"},
    "status": "completed",
    "conclusion": "success",
    "head_sha": sha,
}
checks = [
    {
        "name": n,
        "app": {"slug": "github-actions"},
        "status": "completed",
        "conclusion": "success",
        "id": i,
        "details_url": "https://github.com/agent-teams-ai/sync-foundation/actions/runs/"
        + str([124, 123, 125, 125, 125][i - 1])
        + "/job/"
        + str(i),
    }
    for i, n in enumerate(
        [
            "admission / repository-admission",
            "native-sync",
            "Analyze (actions)",
            "Analyze (javascript-typescript)",
            "Analyze (python)",
        ],
        1,
    )
]
(fixtures / "run.json").write_text(json.dumps(run))
admission = run | {"path": ".github/workflows/repository-admission.yml"}
codeql = run | {"path": "dynamic/github-code-scanning/codeql", "event": "dynamic"}
(fixtures / "admission.json").write_text(json.dumps(admission))
(fixtures / "codeql.json").write_text(json.dumps(codeql))
(fixtures / "main").write_text(sha + "\n")
(fixtures / "checks.json").write_text(json.dumps([{"check_runs": checks}]))
receipt = {
    "sourceRevision": sha,
    "serviceAndChromium": True,
    "archiveSha256": hashlib.sha256(arc.read_bytes()).hexdigest(),
}
(fixtures / "installed-hosts.json").write_text(json.dumps(receipt))
release = {
    "source": {"revision": sha, "declaredRevision": sha, "state": "clean"},
    "sourceUnchanged": True,
    "positive": {"outcome": "passed"},
    "negative": {"report": {"outcome": "rejected"}},
}
(fixtures / "release-qualification.json").write_text(json.dumps(release))
env = os.environ | {
    "PATH": str(root / "bin") + ":" + os.environ["PATH"],
    "EVENT_NAME": "workflow_dispatch",
    "REQUESTED_RELEASE_VERSION": version,
    "REQUESTED_RUN_ID": "123",
    "GITHUB_REPOSITORY": "agent-teams-ai/sync-foundation",
    "GITHUB_SHA": sha,
    "GITHUB_SERVER_URL": "https://github.com",
    "FIXTURE_DIR": str(fixtures),
}


def test(name, expected):
    with tempfile.TemporaryDirectory(dir=root / "output") as d:
        env["RUNNER_TEMP"] = d
        env["GITHUB_ENV"] = d + "/env"
        shutil.copytree(fixtures, pathlib.Path(d) / "qualified")
        r = subprocess.run(
            ["bash", str(root / "verify.sh")],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        print(
            name,
            "PASS" if (r.returncode == 0) == expected else "FAIL",
            r.returncode,
            r.stderr[-300:],
        )
        assert (r.returncode == 0) == expected


test("valid", True)
env["REQUESTED_RELEASE_VERSION"] = ""
test("missing explicit version", False)
env["REQUESTED_RELEASE_VERSION"] = "0.0.0"
test("wrong explicit version", False)
env["REQUESTED_RELEASE_VERSION"] = version
checks[-1]["conclusion"] = "failure"
(fixtures / "checks.json").write_text(json.dumps([{"check_runs": checks}]))
test("failed Python CodeQL", False)
checks[-1]["conclusion"] = "success"
(fixtures / "checks.json").write_text(json.dumps([{"check_runs": checks}]))
(fixtures / "main").write_text("0" * 40 + "\n")
test("wrong main", False)
(fixtures / "main").write_text(sha + "\n")
receipt["archiveSha256"] = "0" * 64
(fixtures / "installed-hosts.json").write_text(json.dumps(receipt))
test("wrong digest", False)
receipt["archiveSha256"] = hashlib.sha256(arc.read_bytes()).hexdigest()
(fixtures / "installed-hosts.json").write_text(json.dumps(receipt))
checks[0]["conclusion"] = "failure"
(fixtures / "checks.json").write_text(json.dumps([{"check_runs": checks}]))
test("failed admission", False)
checks[0]["conclusion"] = "success"
(fixtures / "checks.json").write_text(json.dumps([{"check_runs": checks}]))
script2 = subprocess.check_output(
    [
        "node",
        "-e",
        "const y=require('yaml'),f=require('fs');process.stdout.write(y.parse(f.readFileSync('.github/workflows/powersync-qualification.yml','utf8')).jobs.publish.steps[3].run)",
    ],
    cwd=repo,
    text=True,
)
(root / "publish.sh").write_text(script2)
import base64

integrity = (
    "sha512-" + base64.b64encode(hashlib.sha512(arc.read_bytes()).digest()).decode()
)
(root / "bin" / "curl").write_text(
    """#!/bin/bash\nset -eu\nwhile [[ $# -gt 0 ]]; do if [[ "$1" == "--output" ]]; then out="$2"; shift 2; else shift; fi; done\nprintf '{"dist":{"integrity":"%s"}}' "$MOCK_REMOTE_INTEGRITY" > "$out"\nprintf '%s' "$MOCK_HTTP_STATUS"\n"""
)
(root / "bin" / "curl").chmod(0o755)
(root / "bin" / "npm").write_text("""#!/bin/bash
set -eu
if [[ "$1" == publish ]]; then
  printf 'publish\\n' >> "$MOCK_LOG"
elif [[ "$1" == view && "$3" == dist.integrity ]]; then
  reads=0; [[ ! -f "$MOCK_READS" ]] || reads=$(cat "$MOCK_READS")
  reads=$((reads + 1)); printf '%s' "$reads" > "$MOCK_READS"
  if (( reads <= MOCK_PENDING_READS )); then exit 1; fi
  printf '"%s"\\n' "$MOCK_INTEGRITY"
elif [[ "$1" == view ]]; then
  printf '"%s"\\n' "$MOCK_PREDICATE"
else exit 9; fi
""")
(root / "bin" / "npm").chmod(0o755)


def publish_test(
    name,
    status,
    remote,
    expected,
    expected_calls,
    predicate="https://slsa.dev/provenance/v1",
    pending_reads=0,
    run_attempt=1,
):
    with tempfile.TemporaryDirectory(dir=root / "output") as d:
        q = pathlib.Path(d) / "qualified"
        q.mkdir()
        shutil.copy(arc, q / "sync-foundation.tgz")
        log = pathlib.Path(d) / "log"
        e = env | {
            "RUNNER_TEMP": d,
            "GITHUB_ENV": str(pathlib.Path(d) / "env"),
            "RELEASE_SHA": sha,
            "RELEASE_VERSION": version,
            "MOCK_HTTP_STATUS": status,
            "MOCK_REMOTE_INTEGRITY": remote,
            "MOCK_INTEGRITY": integrity,
            "MOCK_PREDICATE": predicate,
            "MOCK_LOG": str(log),
            "MOCK_READS": str(pathlib.Path(d) / "reads"),
            "MOCK_PENDING_READS": str(pending_reads),
            "GITHUB_RUN_ATTEMPT": str(run_attempt),
        }
        r = subprocess.run(
            ["bash", str(root / "publish.sh")],
            env=e,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        count = log.read_text().count("publish") if log.exists() else 0
        ok = (r.returncode == 0) == expected and count == expected_calls
        print(
            name,
            "PASS" if ok else "FAIL",
            r.returncode,
            "publishes",
            count,
            r.stderr[-120:],
        )
        assert ok


publish_test("absent publishes once", "404", "", True, 1)
publish_test("delayed registry visibility", "404", "", True, 1, pending_reads=3)
publish_test(
    "visibility timeout never republishes", "404", "", False, 1, pending_reads=40
)
publish_test("missing version on rerun refuses", "404", "", False, 0, run_attempt=2)
publish_test("identical skips", "200", integrity, True, 0)
publish_test("different integrity refuses", "200", "sha512-wrong", False, 0)
publish_test("registry error refuses", "500", "", False, 0)
publish_test("missing provenance refuses", "200", integrity, False, 0, "missing")
admission["path"] = ".github/workflows/incorrect.yml"
(fixtures / "admission.json").write_text(json.dumps(admission))
test("spoofed admission workflow", False)

script3 = subprocess.check_output(
    [
        "node",
        "-e",
        "const y=require('yaml'),f=require('fs');process.stdout.write(y.parse(f.readFileSync('.github/workflows/powersync-qualification.yml','utf8')).jobs.publish.steps[4].run)",
    ],
    cwd=repo,
    text=True,
)
(root / "attestation.sh").write_text(script3)
(root / "bin" / "npm").write_text("""#!/bin/bash
set -eu
if [[ "$1" == install ]]; then
  mkdir -p node_modules/@agent-teams/sync-foundation
  printf '%s\\n' '{"type":"module","exports":"./index.js"}' > node_modules/@agent-teams/sync-foundation/package.json
  printf '%s\\n' 'export function settleUpload() {}' > node_modules/@agent-teams/sync-foundation/index.js
elif [[ "$1" == audit ]]; then cat "$MOCK_AUDIT"; else exit 9; fi
""")
statement = {
    "subject": [{"digest": {"sha512": hashlib.sha512(arc.read_bytes()).hexdigest()}}],
    "predicate": {
        "buildDefinition": {
            "externalParameters": {
                "workflow": {
                    "repository": "https://github.com/agent-teams-ai/sync-foundation",
                    "path": ".github/workflows/powersync-qualification.yml",
                }
            },
            "resolvedDependencies": [
                {
                    "uri": "git+https://github.com/agent-teams-ai/sync-foundation@refs/heads/main",
                    "digest": {"gitCommit": sha},
                }
            ],
        }
    },
}


def attestation_test(name, expected):
    payload = base64.b64encode(json.dumps(statement).encode()).decode()
    report = {
        "verified": [
            {
                "name": "@agent-teams/sync-foundation",
                "version": version,
                "attestationBundles": [
                    {
                        "predicateType": "https://slsa.dev/provenance/v1",
                        "bundle": {"dsseEnvelope": {"payload": payload}},
                    }
                ],
            }
        ]
    }
    (fixtures / "audit.json").write_text(json.dumps(report))
    with tempfile.TemporaryDirectory(dir=root / "output") as d:
        q = pathlib.Path(d) / "qualified"
        q.mkdir()
        shutil.copy(arc, q / "sync-foundation.tgz")
        e = env | {
            "RUNNER_TEMP": d,
            "RELEASE_SHA": sha,
            "RELEASE_VERSION": version,
            "RELEASE_NEW_PUBLISH": "true",
            "MOCK_AUDIT": str(fixtures / "audit.json"),
        }
        r = subprocess.run(
            ["bash", str(root / "attestation.sh")],
            env=e,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        ok = (r.returncode == 0) == expected
        print(name, "PASS" if ok else "FAIL", r.returncode, r.stderr[-120:])
        assert ok


attestation_test("valid provenance", True)
statement["subject"][0]["digest"]["sha512"] = "0" * 128
attestation_test("wrong provenance subject", False)
statement["subject"][0]["digest"]["sha512"] = hashlib.sha512(
    arc.read_bytes()
).hexdigest()
statement["predicate"]["buildDefinition"]["resolvedDependencies"][0]["digest"][
    "gitCommit"
] = ("0" * 40)
attestation_test("wrong provenance source", False)
