/**
 * 本地零依赖 GitHub 同步推送脚本（无需安装 git.exe）
 *
 * 用法：
 *   node scripts/push-to-github.mjs
 *   $env:GITHUB_TOKEN="ghp_xxx"; node scripts/push-to-github.mjs
 *   node scripts/push-to-github.mjs --token=ghp_xxx --all
 *
 * 说明：
 *   1. 先在本机执行免登录实时抓取（绕开海外 GitHub Actions IP 被楚天云拦截的问题）
 *   2. 若提供 GITHUB_TOKEN（需 repo 写入权限），自动通过 GitHub Contents API 将最新数据
 *      推送至 attentionisyouneed/wust-talks (main 分支)，触发 Pages 自动重新部署。
 *   3. 加上 --all 参数可同时推送脚本与 workflow 文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runOfficialSync } from './sync-official-json.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const REPO = 'attentionisyouneed/wust-talks';
const BRANCH = 'main';

const args = process.argv.slice(2);
const tokenArg = args.find((a) => a.startsWith('--token='))?.slice('--token='.length) || '';
const token = (tokenArg || process.env.GITHUB_TOKEN || '').trim();
const pushAll = args.includes('--all');
const skipSync = args.includes('--skip-sync');

const DATA_FILES = [
  'app/src/main/assets/www/live-data.json',
  'app/src/main/assets/www/demo-data.js',
];
const ALL_FILES = [
  'scripts/sync-official-json.mjs',
  'scripts/push-to-github.mjs',
  '.github/workflows/sync-wust-official.yml',
  ...DATA_FILES,
];

async function githubRequest(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${token}`,
      'User-Agent': 'wust-talks-local-sync',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {}),
    },
  });
  return res;
}

async function putFile(repoPath, localPath, message) {
  const contentBuf = fs.readFileSync(localPath);
  const contentB64 = contentBuf.toString('base64');
  const apiUrl = `https://api.github.com/repos/${REPO}/contents/${repoPath}`;

  let sha;
  const getRes = await githubRequest(`${apiUrl}?ref=${encodeURIComponent(BRANCH)}`);
  if (getRes.ok) {
    const info = await getRes.json();
    sha = info.sha;
    const remoteClean = String(info.content || '').replace(/\s+/g, '');
    if (remoteClean && remoteClean === contentB64) {
      console.log(`[push-github] SKIP unchanged: ${repoPath}`);
      return false;
    }
  } else if (getRes.status !== 404) {
    throw new Error(`GET ${repoPath} failed: HTTP ${getRes.status} ${await getRes.text()}`);
  }

  const body = {
    message,
    content: contentB64,
    branch: BRANCH,
    ...(sha ? { sha } : {}),
  };

  const putRes = await githubRequest(apiUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!putRes.ok) {
    throw new Error(`PUT ${repoPath} failed: HTTP ${putRes.status} ${await putRes.text()}`);
  }
  const result = await putRes.json();
  console.log(`[push-github] OK: ${repoPath} -> ${result.commit?.sha?.slice(0, 7) || 'committed'}`);
  return true;
}

async function main() {
  if (!skipSync) {
    const syncRes = await runOfficialSync({ writeFiles: true });
    const pub = syncRes.talks.filter((t) => t.status === 'published').length;
    console.log(
      `[push-github] Local sync ${syncRes.preserved ? 'PRESERVED' : 'OK'}: total=${syncRes.talks.length}, published=${pub}, jobfairs=${syncRes.jobfairs.length}`
    );
    if (syncRes.preserved && !pushAll) {
      console.warn('[push-github] Skipping remote push because local sync did not fetch fresh live data.');
      return;
    }
  }

  if (!token) {
    console.log('[push-github] GITHUB_TOKEN not set; local files updated only.');
    console.log('[push-github] To push automatically, run:');
    console.log('  $env:GITHUB_TOKEN="ghp_xxx"; node scripts/push-to-github.mjs');
    return;
  }

  const files = pushAll ? ALL_FILES : DATA_FILES;
  const stamp = new Date().toISOString();
  let updated = 0;
  for (const rel of files) {
    const full = path.join(ROOT_DIR, rel);
    const msg = `chore(sync): update ${path.basename(rel)} (${stamp})`;
    const changed = await putFile(rel, full, msg);
    if (changed) updated += 1;
  }
  console.log(`[push-github] Done. ${updated}/${files.length} file(s) updated on ${REPO}@${BRANCH}.`);
}

main().catch((err) => {
  console.error('[push-github] FAILED:', err?.message || err);
  process.exit(1);
});
