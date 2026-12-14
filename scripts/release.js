const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packagePath = path.join(root, "package.json");
const lockPath = path.join(root, "package-lock.json");
const dryRun = process.argv.includes("--dry-run");
const gitExecutable = process.platform === "win32"
  ? [
      process.env.GIT_EXECUTABLE,
      path.join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe"),
      path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Git", "cmd", "git.exe"),
      "git"
    ].find(candidate => candidate && (candidate === "git" || fs.existsSync(candidate)))
  : "git";

function git(args, capture = false) {
  const output = execFileSync(gitExecutable, args, {
    cwd: root,
    encoding: capture ? "utf8" : undefined,
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit"
  });
  return capture ? output.trim() : "";
}

function bumpPatch(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version);
  if (!match) throw new Error(`지원하지 않는 버전 형식입니다: ${version}`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function run() {
  const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const currentVersion = pkg.version;
  const nextVersion = bumpPatch(currentVersion);
  const tag = `v${nextVersion}`;

  if (lock.version !== currentVersion || lock.packages?.[""]?.version !== currentVersion) {
    throw new Error("package.json과 package-lock.json 버전이 일치하지 않습니다.");
  }

  if (dryRun) {
    console.log(`Release dry run: ${currentVersion} -> ${nextVersion} (${tag})`);
    console.log("실행 순서: 버전 갱신 → 커밋/태그 → origin 푸시 → GitHub Actions에서 Windows/macOS 빌드 및 Release 발행");
    return;
  }

  const changes = git(["status", "--porcelain"], true);
  if (changes) {
    throw new Error("먼저 코드 변경을 커밋하고 작업 트리를 깨끗하게 만들어 주세요. 배포 스크립트는 미커밋 파일을 자동으로 포함하지 않습니다.");
  }

  const branch = git(["branch", "--show-current"], true);
  if (!branch) throw new Error("detached HEAD에서는 배포할 수 없습니다.");
  git(["remote", "get-url", "origin"], true);

  pkg.version = nextVersion;
  lock.version = nextVersion;
  lock.packages[""].version = nextVersion;
  writeJson(packagePath, pkg);
  writeJson(lockPath, lock);

  git(["add", "--", "package.json", "package-lock.json"]);
  git([
    "commit",
    "-m",
    `chore(release): ${tag}\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`
  ]);
  git(["tag", "-a", tag, "-m", `Canticle ${tag}`]);
  git(["push", "origin", branch]);
  git(["push", "origin", tag]);

  console.log(`Release ${tag}를 푸시했습니다. GitHub Actions가 Windows/macOS 빌드와 Release 업로드를 진행합니다.`);
}

try {
  run();
} catch (error) {
  console.error(`Release 실패: ${error.message}`);
  process.exitCode = 1;
}
