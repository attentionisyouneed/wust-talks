/**
 * 武科大宣讲会 · 纯 HTTP 零依赖官网实时抓取与云端快照生成脚本
 *
 * 多通道免登录抓取架构（针对 2026-12-22 官网登录墙升级与海外 IP 熔断保护）：
 * 1. 主通道：公开就业日历 JSON 接口 POST https://wust.91wllm.cn/default/date（免登录）
 * 2. 副通道：公开桌面端/移动端首页 GET https://wust.91wllm.cn/（免登录）
 * 3. 兼容通道：旧版列表页 /teachin/index?page=1 与 /jobfair/index?page=1（遇 302 登录墙快速跳过）
 * 4. 详情页按需增强：若遇到 /user/login 跳转，立即锁定跳过后续详情请求，1 秒内完成同步
 * 5. 海外 Geo-IP 防火墙安全熔断：若所有通道均不可达（如 GitHub 美国节点被楚天云拦截），
 *    仅刷新本地缓存的 today 与已过期状态，绝不覆盖已有宣讲会数据，并以退出码 0 结束。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WWW_DIR = path.join(ROOT_DIR, 'app', 'src', 'main', 'assets', 'www');
const DEMO_DATA_PATH = path.join(WWW_DIR, 'demo-data.js');
const LIVE_JSON_PATH = path.join(WWW_DIR, 'live-data.json');

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BASE_URL = 'https://wust.91wllm.cn';

const TZ8 = 8 * 3600000;
const DAY = 86400000;
const pad2 = (n) => String(n).padStart(2, '0');

function dateKeyOf(ms) {
  const d = new Date(ms + TZ8);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}
function weekKeyOf(ms) {
  const [y, m, d] = dateKeyOf(ms).split('-').map(Number);
  const lm = Date.UTC(y, m - 1, d) - TZ8;
  const wd = (new Date(lm + TZ8).getUTCDay() + 6) % 7;
  const mon = lm - wd * DAY;
  const iy = new Date(mon + 3 * DAY + TZ8).getUTCFullYear();
  const j4 = Date.UTC(iy, 0, 4) - TZ8;
  const j4wd = (new Date(j4 + TZ8).getUTCDay() + 6) % 7;
  return `${iy}-W${pad2(Math.floor((mon - (j4 - j4wd * DAY)) / (7 * DAY)) + 1)}`;
}
function parseRange(dateStr, sClock, eClock) {
  const normDate = String(dateStr).replace(/\./g, '-');
  const [y, m, d] = normDate.split('-').map(Number);
  const [sh, sm] = String(sClock || '14:00').split(':').map(Number);
  const [eh, em] = String(eClock || '16:00').split(':').map(Number);
  return {
    dateKey: `${y}-${pad2(m)}-${pad2(d)}`,
    startTime: Date.UTC(y, m - 1, d, sh, sm) - TZ8,
    endTime: Date.UTC(y, m - 1, d, eh, em) - TZ8,
  };
}
function stripTags(s) {
  return String(s || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function balanceParens(val) {
  if (typeof val === 'string') {
    const opens = (val.match(/\(/g) || []).length;
    const closes = (val.match(/\)/g) || []).length;
    return opens > closes ? val + ')'.repeat(opens - closes) : val;
  }
  if (Array.isArray(val)) return val.map(balanceParens);
  if (val && typeof val === 'object') {
    for (const k of Object.keys(val)) val[k] = balanceParens(val[k]);
  }
  return val;
}

function normalizeCampus(text) {
  if (/青山/.test(text)) return 'campus_qingshan';
  if (/黄家湖|洪山|教十一楼|教一楼|教五楼|北苑|南苑/.test(text)) return 'campus_hongshan';
  return 'campus_other';
}
const CAMPUS_LABEL = {
  campus_qingshan: '青山校区',
  campus_hongshan: '洪山校区',
  campus_other: '其他校区',
};

const JOB_CATEGORIES = [
  { id: 'job_rd', name: '研发技术', match: /研发|开发|软件|算法|AI|人工智能|数据|测试|需求分析|研究员|智能|信息安全|IT|技术/ },
  { id: 'job_engineer', name: '工程制造', match: /工程师|工艺|机械|电气|冶金|材料|能源|动力|结构设计|安全环保|检测|设备|技师|生产计划|采购员|装配|电子系统|建设/ },
  { id: 'job_product', name: '产品运营', match: /产品|运营|数据分析|用户|内容|新媒体/ },
  { id: 'job_market', name: '市场营销', match: /市场|营销|销售|业务|外贸|跨境电商|商务|拓展/ },
  { id: 'job_manage', name: '管理职能', match: /管培生|储备干部|职能|人力|行政|财务|会计|审计|法务|咨询|顾问|供应链|管理岗/ },
  { id: 'job_design', name: '设计创意', match: /设计|视觉|产品设计师|环境设计|创意/ },
  { id: 'job_edu', name: '教育培训', match: /教育|教师|中学|培训|学科老师|课程顾问|教务/ },
  { id: 'job_tech_service', name: '技术服务', match: /实施|运维|支持|售后|交付|客户服务/ },
  { id: 'job_other', name: '其他岗位', match: /.*/ },
];
function jobCategoriesOf(positions, title = '') {
  const labels = new Set();
  const list = positions?.length ? positions : [title];
  for (const p of list) {
    const hit = JOB_CATEGORIES.find((c) => c.match.test(p));
    if (hit) labels.add(hit.name);
  }
  return labels.size ? [...labels] : ['其他岗位'];
}

function makeLoginError(location) {
  return Object.assign(new Error(`LOGIN_REQUIRED (${location})`), { code: 'LOGIN_REQUIRED' });
}

function resolveRedirectUrl(currentUrl, loc) {
  if (!loc) return '';
  try {
    return new URL(loc, currentUrl).toString();
  } catch {
    return loc;
  }
}

async function fetchHtml(urlPath, optionsOrTimeout = {}) {
  const opts =
    typeof optionsOrTimeout === 'number'
      ? { timeoutMs: optionsOrTimeout }
      : (optionsOrTimeout || {});
  const ua = opts.ua || MOBILE_UA;
  const timeoutMs = opts.timeoutMs || 8000;
  const retries = opts.retries ?? 2;
  const initialUrl = urlPath.startsWith('http') ? urlPath : `${BASE_URL}${urlPath}`;

  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      let targetUrl = initialUrl;
      let res = await fetch(targetUrl, {
        redirect: 'manual',
        headers: {
          'User-Agent': ua,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9',
          'Referer': `${BASE_URL}/`,
        },
        signal: ctrl.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location') || '';
        if (/\/user\/login/i.test(loc)) {
          throw makeLoginError(loc);
        }
        const nextUrl = resolveRedirectUrl(targetUrl, loc);
        if (!nextUrl) throw new Error(`HTTP ${res.status} without Location for ${targetUrl}`);
        targetUrl = nextUrl;
        res = await fetch(targetUrl, {
          redirect: 'manual',
          headers: {
            'User-Agent': ua,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9',
            'Referer': `${BASE_URL}/`,
          },
          signal: ctrl.signal,
        });
        if (res.status >= 300 && res.status < 400) {
          const loc2 = res.headers.get('location') || '';
          if (/\/user\/login/i.test(loc2)) throw makeLoginError(loc2);
          throw new Error(`Too many redirects (${res.status}) for ${initialUrl}`);
        }
      }

      if (!res.ok) throw new Error(`HTTP ${res.status} for ${targetUrl}`);
      const text = await res.text();
      if (text && text.length > 500) return text;
      throw new Error(`Empty/short HTML (${text.length} bytes) for ${targetUrl}`);
    } catch (err) {
      if (err?.code === 'LOGIN_REQUIRED') throw err;
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, attempt * 1000));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function fetchCalendarMonth(year, month, timeoutMs = 8000, retries = 2) {
  const url = `${BASE_URL}/default/date`;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          'User-Agent': DESKTOP_UA,
          'Accept': 'application/json, text/javascript, */*; q=0.01',
          'Accept-Language': 'zh-CN,zh;q=0.9',
          'Referer': `${BASE_URL}/`,
        },
        body: `year=${encodeURIComponent(year)}&month=${encodeURIComponent(month)}`,
        signal: ctrl.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location') || '';
        console.warn(`[sync-official] calendar ${year}-${month} redirected to ${loc}`);
        return {};
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for calendar ${year}-${month}`);
      }
      const data = await res.json();
      return data && typeof data === 'object' ? data : {};
    } catch (err) {
      console.warn(`[sync-official] calendar ${year}-${month} attempt ${attempt}/${retries} failed: ${err?.message || err}`);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, attempt * 1000));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return {};
}

export function decode91wllmContent(html) {
  const m = html.match(/Base64\.decode\(unzip\("([^"]+)"\)\.substr\((\d+)\)\)\.substr\((\d+)\)/);
  if (!m) return '';
  try {
    const inflated = zlib.inflateSync(Buffer.from(m[1], 'base64')).toString('utf8');
    const step1 = inflated.slice(Number(m[2]));
    const rawHtml = Buffer.from(step1, 'base64').toString('utf8');
    const slicedHtml = [...rawHtml].slice(Number(m[3])).join('');
    const text = stripTags(slicedHtml);
    if (text) return text.slice(0, 1800);
    if (/<img\b/i.test(slicedHtml)) {
      return '企业已发布图文招聘海报简章，点击下方官方公告链接可查看完整高清原图。';
    }
    return '';
  } catch {
    return '';
  }
}

export function parseCalendarDateMaps(maps) {
  const merged = {};
  for (const data of Array.isArray(maps) ? maps : [maps]) {
    if (!data || typeof data !== 'object') continue;
    for (const [k, v] of Object.entries(data)) {
      if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(k) && typeof v === 'string' && v.trim()) {
        merged[k] = v;
      }
    }
  }

  const sortedEntries = Object.entries(merged)
    .map(([k, html]) => {
      const [y, m, d] = k.split('-').map(Number);
      return {
        dateStr: `${y}-${pad2(m)}-${pad2(d)}`,
        sortKey: y * 10000 + m * 100 + d,
        html,
      };
    })
    .sort((a, b) => a.sortKey - b.sortKey);

  const talks = [];
  const jobfairs = [];
  const seenTalk = new Set();
  const seenFair = new Set();

  const pairRe =
    /<li>[\s\S]*?<a\b([^>]*)href="\/(teachin|jobfair)\/view\/id\/(\d+)"[^>]*>([\s\S]*?)<\/a>\s*<\/li>\s*<li class="date-subtitle">([\s\S]*?)<\/li>/g;

  for (const { dateStr, html } of sortedEntries) {
    for (const m of html.matchAll(pairRe)) {
      const attrs = m[1] || '';
      const kind = m[2];
      const sid = m[3];
      const rawTitle = m[4];
      const rawSub = m[5];
      const subText = stripTags(rawSub).replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');

      if (kind === 'teachin') {
        if (seenTalk.has(sid)) continue;
        seenTalk.add(sid);
        const zm = attrs.match(/data-zone=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/);
        const zone = stripTags(zm?.[1] || zm?.[2] || zm?.[3] || '');
        const companyName = stripTags(rawTitle);
        if (!companyName) continue;

        const tm = subText.match(/【(\d{2}:\d{2})\s*[-~]\s*(\d{2}:\d{2})】/);
        const sClock = tm?.[1] || '14:00';
        const eClock = tm?.[2] || '16:00';

        let loc = subText
          .replace(/【[^】]*】/g, '')
          .replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
        if (zone && loc.startsWith(zone + zone)) {
          loc = loc.slice(zone.length).trim();
        }
        if (loc.startsWith('空中宣讲会')) {
          loc = loc.replace(/^空中宣讲会/, '').trim() || '线上宣讲';
        }
        if (!loc) {
          loc = zone.includes('空') ? '线上宣讲' : (zone || '校内宣讲');
        }

        talks.push({
          sourceId: sid,
          companyName,
          statusText: zone,
          location: loc,
          timeText: `${dateStr} ${sClock}-${eClock}`,
          dateStr,
          sClock,
          eClock,
          sourceUrl: `${BASE_URL}/teachin/view/id/${sid}`,
        });
      } else if (kind === 'jobfair') {
        if (seenFair.has(sid)) continue;
        seenFair.add(sid);
        const title = stripTags(rawTitle).replace(/^【学生邀请函】/, '').trim();
        if (!title) continue;
        const bracket = subText.match(/【([^】]+)】/)?.[1] || '';
        const place =
          subText
            .replace(/【[^】]*】/g, '')
            .replace(/^[\s\u3000]+|[\s\u3000]+$/g, '') || '武汉科技大学';
        const date = /^\d{2}:\d{2}/.test(bracket)
          ? `${dateStr} ${bracket}`
          : (bracket ? `${dateStr} (${bracket.replace('~', ' ~ ')})` : dateStr);

        jobfairs.push({
          title,
          date,
          place,
          url: `${BASE_URL}/jobfair/view/id/${sid}`,
        });
      }
    }
  }

  return { talks, jobfairs };
}

export function parseDesktopHomepage(html, nowMs = Date.now()) {
  const talks = [];
  const dNow = new Date(nowMs + TZ8);
  const curYear = dNow.getUTCFullYear();
  const curMonth = dNow.getUTCMonth() + 1;

  const blocks = html.split(/<div class="cont clearfix">/i).slice(1);
  for (const blk of blocks) {
    const idm = blk.match(/href="\/teachin\/view\/id\/(\d+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!idm) continue;
    const sourceId = idm[1];
    const companyName = stripTags(idm[2]);
    if (!companyName) continue;

    const dm = blk.match(/<div class="new-time">\s*<p>(\d{1,2})月<\/p>\s*<p>(\d{1,2})日<\/p>/i);
    const tm = blk.match(/<span class="time">\s*(\d{2}:\d{2})\s*[-~]\s*(\d{2}:\d{2})\s*<\/span>/i);
    if (!dm || !tm) continue;

    const month = Number(dm[1]);
    const day = Number(dm[2]);
    let year = curYear;
    if (month === 1 && curMonth === 12) year = curYear + 1;
    else if (month === 12 && curMonth === 1) year = curYear - 1;
    const dateStr = `${year}-${pad2(month)}-${pad2(day)}`;
    const sClock = tm[1];
    const eClock = tm[2];

    const addrRaw = blk.match(/<span class="address">([\s\S]*?)<\/span>/i)?.[1] || '';
    const location = stripTags(addrRaw) || '校内宣讲';
    let statusText = '';
    if (/已取消|取消/.test(blk)) statusText = '已取消';
    else if (/已举办/.test(blk)) statusText = '已举办';
    else if (/线上|空宣|空中宣讲/.test(location + companyName)) statusText = '空中宣讲会';

    talks.push({
      sourceId,
      companyName,
      statusText,
      location,
      timeText: `${dateStr} ${sClock}-${eClock}`,
      dateStr,
      sClock,
      eClock,
      sourceUrl: `${BASE_URL}/teachin/view/id/${sourceId}`,
    });
  }

  return talks;
}

export function parseMobileHomeJobfairs(html) {
  const out = [];
  const ulMatch = html.match(/<ul class="infolist jobfair">([\s\S]*?)<\/ul>\s*<\/div>/i);
  const scope = ulMatch ? ulMatch[1] : html;
  const liRe = /<li>\s*<a href="\/jobfair\/view\/id\/(\d+)">([\s\S]*?)<\/a>\s*<\/li>/gi;
  for (const m of scope.matchAll(liRe)) {
    const sid = m[1];
    const body = m[2];
    const rawTitle = stripTags(body.match(/<b>([\s\S]*?)<\/b>/i)?.[1] || '');
    if (!rawTitle) continue;
    const place = stripTags(body.match(/jysdicon-time"><\/i>([^<]+)/i)?.[1] || '') || '武汉科技大学';
    const dateRaw = stripTags(body.match(/<div class="left-text">([\s\S]*?)<\/div>/i)?.[1] || '');
    out.push({
      title: rawTitle.replace(/^【学生邀请函】/, '').trim(),
      date: dateRaw,
      place,
      url: `${BASE_URL}/jobfair/view/id/${sid}`,
    });
  }
  return out;
}

export function parseMobileTeachinList(html) {
  const out = [];
  const liRe = /<li>\s*<a href="\/teachin\/view\/id\/(\d+)">([\s\S]*?)<\/a>\s*<\/li>/g;
  for (const m of html.matchAll(liRe)) {
    const sourceId = m[1];
    const body = m[2];
    const stateText = stripTags(body.match(/<span class="State[^"]*">([\s\S]*?)<\/span>/)?.[1] || '');
    const companyName = stripTags(body.match(/<span class="text-titles">([\s\S]*?)<\/span>/)?.[1] || '');
    const locText = stripTags(body.match(/<span class="icon-map-marker[^"]*">([\s\S]*?)<\/span>/)?.[1] || '');
    const timeRaw = stripTags(body.match(/<p class="icon-time">([\s\S]*?)<\/p>/)?.[1] || '');
    const tm = timeRaw.match(/(\d{4}[-.]\d{2}[-.]\d{2})\s+(\d{2}:\d{2})-(\d{2}:\d{2})/);
    if (!companyName || !tm) continue;
    out.push({
      sourceId,
      companyName,
      statusText: stateText,
      location: locText || (stateText.includes('空') ? '线上宣讲' : '校内宣讲'),
      timeText: `${tm[1].replace(/\./g, '-')} ${tm[2]}-${tm[3]}`,
      dateStr: tm[1],
      sClock: tm[2],
      eClock: tm[3],
      sourceUrl: `${BASE_URL}/teachin/view/id/${sourceId}`,
    });
  }
  return out;
}

export function parseMobileJobfairList(html) {
  const out = [];
  const liRe = /<li>\s*<a href="\/jobfair\/view\/id\/(\d+)">([\s\S]*?)<\/a>\s*<\/li>/g;
  for (const m of html.matchAll(liRe)) {
    const sid = m[1];
    const body = m[2];
    const h5Spans = [...body.matchAll(/<span(?![^>]*class="State)[^>]*>([\s\S]*?)<\/span>/g)];
    const rawTitle = stripTags(h5Spans[h5Spans.length - 1]?.[1] || '');
    const place = stripTags(body.match(/<p class="icon-map-marker">([\s\S]*?)<\/p>/)?.[1] || '');
    const dateRaw = stripTags(body.match(/<p class="icon-time">([\s\S]*?)<\/p>/)?.[1] || '').replace(/\./g, '-');
    if (!rawTitle) continue;
    out.push({
      title: rawTitle.replace(/^【学生邀请函】/, '').trim(),
      date: dateRaw,
      place: place || '武汉科技大学',
      url: `${BASE_URL}/jobfair/view/id/${sid}`,
    });
  }
  return out;
}

export function parseMobileTeachinDetail(html, sourceId) {
  const cancelReasonRaw = stripTags(html.match(/取消原因：([^<]+)/)?.[1] || '').replace(/[。\s.]+$/, '');
  const isCancelled = Boolean(cancelReasonRaw) || /活动已取消/.test(html);
  const addrMatch = html.match(/<span class="label">宣讲地址：<\/span>\s*<span>([\s\S]*?)<\/span>/);
  const addr = stripTags(addrMatch?.[1] || '');
  const catMatch = html.match(/<span class="label">宣讲类别：<\/span>\s*<span>([\s\S]*?)<\/span>/);
  const category = stripTags(catMatch?.[1] || '');

  const posSet = new Set();
  for (const pm of html.matchAll(/onclick="setJid\(\d+\)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const p = stripTags(pm[1]);
    if (p) posSet.add(p);
  }
  const announcement = decode91wllmContent(html);

  return {
    sourceId: String(sourceId),
    isCancelled,
    cancelReason: cancelReasonRaw || (isCancelled ? '官网已标注活动取消' : ''),
    location: addr && addr !== '地址待定' ? addr : '',
    category,
    positions: [...posSet].slice(0, 12),
    announcement,
  };
}

export async function runOfficialSync({ writeFiles = true, maxDetails = 10, forceFailNetwork = false } = {}) {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(DEMO_DATA_PATH, 'utf8'), ctx);
  const baseData = ctx.window.DEMO_DATA;
  const official = baseData.official || { colleges: [], majors: [], groups: [] };

  const majorName = Object.fromEntries(official.majors.map((m) => [m.id, m.name]));
  const majorById = Object.fromEntries(official.majors.map((m) => [m.id, m]));
  const collegeName = Object.fromEntries(official.colleges.map((c) => [c.id, c.name]));

  function matchMajorsFromText(text) {
    const matched = [];
    for (const m of official.majors) {
      const clean = m.name.replace(/\(.*?\)/g, '');
      if (clean.length >= 2 && text.includes(clean)) matched.push(m.id);
    }
    if (!matched.length && /计算机|软件|IT|人工智能|信息|通信|电子/.test(text)) {
      matched.push(...official.majors.filter((m) => m.collegeId === 'jsjkx' || m.collegeId === 'dzxx').slice(0, 5).map((m) => m.id));
    }
    if (!matched.length && /城市建设|建筑|土木|建设/.test(text)) {
      matched.push(...official.majors.filter((m) => m.collegeId === 'csjs').slice(0, 5).map((m) => m.id));
    }
    if (!matched.length && /汽车|交通|车辆/.test(text)) {
      matched.push(...official.majors.filter((m) => m.collegeId === 'qcyjt').slice(0, 5).map((m) => m.id));
    }
    if (!matched.length && /机械|电气|自动化|工程|制造|材料|半导体|陶瓷/.test(text)) {
      matched.push(...official.majors.filter((m) => m.collegeId === 'jxzdh' || m.collegeId === 'cl').slice(0, 5).map((m) => m.id));
    }
    if (!matched.length && /钢铁|冶金|化工|化学/.test(text)) {
      matched.push(...official.majors.filter((m) => m.collegeId === 'cl' || m.collegeId === 'hxyhg').slice(0, 4).map((m) => m.id));
    }
    if (!matched.length && /医药|药学|药业|护理|医学|生物|医疗|合成/.test(text)) {
      matched.push(...official.majors.filter((m) => m.collegeId === 'yxb' || m.collegeId === 'smkxyjk' || m.collegeId === 'hxyhg').slice(0, 4).map((m) => m.id));
    }
    if (!matched.length && /管理|管培|营销|市场|商务|外贸|教育|中学|学校|教师|升学/.test(text)) {
      matched.push(...official.majors.filter((m) => m.collegeId === 'som' || m.collegeId === 'fxyjj').slice(0, 4).map((m) => m.id));
    }
    return [...new Set(matched)].slice(0, 10);
  }

  const now = Date.now();
  const today = dateKeyOf(now);
  const dNow = new Date(now + TZ8);
  const currYear = dNow.getUTCFullYear();
  const currMonth = dNow.getUTCMonth() + 1;
  const nextYear = currMonth === 12 ? currYear + 1 : currYear;
  const nextMonth = currMonth === 12 ? 1 : currMonth + 1;

  const logErr = (label, err) => {
    console.warn(`[sync-official] ${label} unavailable: ${err?.message || err}`);
    return '';
  };

  let calCurr = {};
  let calNext = {};
  let desktopHomeHtml = '';
  let mobileHomeHtml = '';
  let page1Html = '';
  let jfHtml = '';

  if (!forceFailNetwork) {
    [calCurr, calNext, desktopHomeHtml, mobileHomeHtml, page1Html, jfHtml] = await Promise.all([
      fetchCalendarMonth(currYear, currMonth, 8000, 2),
      fetchCalendarMonth(nextYear, nextMonth, 8000, 2),
      fetchHtml('/', { ua: DESKTOP_UA, timeoutMs: 8000, retries: 2 }).catch((e) => logErr('desktop-home', e)),
      fetchHtml('/', { ua: MOBILE_UA, timeoutMs: 8000, retries: 2 }).catch((e) => logErr('mobile-home', e)),
      fetchHtml('/teachin/index?page=1', { ua: MOBILE_UA, timeoutMs: 6000, retries: 1 }).catch((e) => logErr('teachin-list', e)),
      fetchHtml('/jobfair/index?page=1', { ua: MOBILE_UA, timeoutMs: 6000, retries: 1 }).catch((e) => logErr('jobfair-list', e)),
    ]);
  }

  const calParsed = parseCalendarDateMaps([calCurr, calNext]);
  const desktopTalks = desktopHomeHtml ? parseDesktopHomepage(desktopHomeHtml, now) : [];
  const legacyTalks = page1Html ? parseMobileTeachinList(page1Html) : [];

  const mergedRaw = [...calParsed.talks, ...desktopTalks, ...legacyTalks];
  const seenLiveSid = new Set();
  const liveList = [];
  for (const item of mergedRaw) {
    if (!item?.sourceId || seenLiveSid.has(item.sourceId)) continue;
    seenLiveSid.add(item.sourceId);
    const { startTime, endTime } = parseRange(item.dateStr, item.sClock, item.eClock);
    liveList.push({ ...item, _startTime: startTime, _endTime: endTime });
  }

  // 海外 Geo-IP 防火墙安全熔断：若所有免登录通道均未拿到数据，保留已有排期并仅刷新过期状态，退出码保持 0
  if (liveList.length === 0) {
    let statusChanged = false;
    const refreshedTalks = (baseData.talks || []).map((t) => {
      if (!t.isCancelled && Number(t.endTime) < now && t.status !== 'expired') {
        statusChanged = true;
        return { ...t, status: 'expired' };
      }
      return t;
    });
    const todayChanged = today !== baseData.today;
    const liveExists = fs.existsSync(LIVE_JSON_PATH);
    console.warn(
      `[sync-official] WARN: fetched 0 live talks from all public routes (possible overseas Geo-IP block by wust.91wllm.cn / 58.49.203.143). Preserving ${refreshedTalks.length} cached talks without overwriting (todayChanged=${todayChanged}, statusChanged=${statusChanged}).`
    );

    const preservedGeneratedAt = baseData.generatedAt || new Date(now).toISOString();
    const preservedPayload = balanceParens({
      ok: false,
      preserved: true,
      generatedAt: preservedGeneratedAt,
      syncedAt: Date.parse(preservedGeneratedAt) || now,
      today,
      talks: refreshedTalks,
      jobfairs: baseData.jobfairs || [],
    });

    if (writeFiles && (todayChanged || statusChanged || !liveExists)) {
      const nextDemoData = balanceParens({
        ...baseData,
        generatedAt: preservedGeneratedAt,
        today,
        talks: refreshedTalks,
        jobfairs: baseData.jobfairs || [],
      });
      fs.writeFileSync(LIVE_JSON_PATH, JSON.stringify(preservedPayload, null, 2) + '\n', 'utf8');
      fs.writeFileSync(DEMO_DATA_PATH, 'window.DEMO_DATA = ' + JSON.stringify(nextDemoData, null, 2) + ';\n', 'utf8');
    }
    return preservedPayload;
  }

  liveList.sort((a, b) => b._startTime - a._startTime);
  const upcomingAndRecent = liveList.filter((it) => it._endTime >= now - 2 * DAY);
  const pastItems = liveList.filter((it) => it._endTime < now - 2 * DAY);
  const uniqueList = [...upcomingAndRecent, ...pastItems].slice(0, Math.max(30, upcomingAndRecent.length));

  const prevBySid = Object.fromEntries((baseData.talks || []).map((t) => [String(t.sourceId), t]));
  const seenSid = new Set();
  const talks = [];
  let detailCount = 0;
  let detailLoginLocked = false;

  for (const item of uniqueList) {
    seenSid.add(item.sourceId);
    const { dateKey, startTime, endTime } = parseRange(item.dateStr, item.sClock, item.eClock);
    const prev = prevBySid[item.sourceId];
    let positions = prev?.positions ? [...prev.positions] : [];
    let announcement = prev?.announcement || '';
    let isCancelled = /取消/.test(item.statusText) || /取消/.test(item.companyName) || Boolean(prev?.isCancelled);
    let cancelReason = isCancelled ? (prev?.cancelReason || '官网已标注取消') : '';
    let location = item.location || prev?.location || '校内宣讲';

    const needsDetail =
      !detailLoginLocked &&
      detailCount < maxDetails &&
      (endTime >= now || !prev || !positions.length || !announcement);
    if (needsDetail) {
      try {
        detailCount += 1;
        const dHtml = await fetchHtml(`/teachin/view/id/${item.sourceId}`, {
          ua: MOBILE_UA,
          timeoutMs: 6000,
          retries: 1,
        });
        const det = parseMobileTeachinDetail(dHtml, item.sourceId);
        if (det.isCancelled) {
          isCancelled = true;
          cancelReason = det.cancelReason;
        }
        if (det.location) location = det.location;
        if (det.positions.length) positions = det.positions;
        if (det.announcement) announcement = det.announcement;
      } catch (err) {
        if (err?.code === 'LOGIN_REQUIRED') {
          detailLoginLocked = true;
          console.warn('[sync-official] Detail pages require login; skipping remaining detail fetches.');
        }
      }
    }

    const majorIds = prev?.majorIds?.length
      ? prev.majorIds
      : matchMajorsFromText(`${item.companyName} ${location} ${positions.join(' ')} ${announcement}`);
    const collegeIds = [...new Set(majorIds.map((id) => majorById[id]?.collegeId).filter(Boolean))];
    const campusId = normalizeCampus(`${item.statusText} ${location}`);
    const status = isCancelled ? 'cancelled' : (endTime < now ? 'expired' : 'published');

    talks.push({
      _id: `wust_${item.sourceId}`,
      sourceId: String(item.sourceId),
      sourceUrl: item.sourceUrl,
      title: prev?.title || `${item.companyName.replace(/校园招聘.*$/, '')}校园招聘宣讲会`,
      companyId: prev?.companyId || `co_${item.sourceId}`,
      companyName: item.companyName,
      campusId,
      campusName: CAMPUS_LABEL[campusId],
      location,
      originalPlace: location,
      dateKey,
      originalDateKey: dateKey,
      weekKey: weekKeyOf(startTime),
      startTime,
      endTime,
      industryName: prev?.industryName || (/空|线上/.test((item.statusText || '') + location) ? '线上空中宣讲' : '校园专场招聘'),
      positions,
      requirements: prev?.requirements || `${item.statusText && item.statusText !== '已举办' ? item.statusText + ' · ' : ''}详见官方招聘公告`,
      announcement: announcement || `举办地点：${location}。当前官网详情页需校内账号登录查看，点击下方官方公告链接可打开原文。`,
      status,
      isCancelled,
      cancelReason,
      collegeIds,
      collegeNames: collegeIds.map((id) => collegeName[id]).filter(Boolean),
      majorIds,
      majorNames: majorIds.map((id) => majorName[id]).filter(Boolean),
      jobCategories: jobCategoriesOf(positions, item.companyName),
      sourceType: 'external',
      detailLoaded: Boolean(positions.length || announcement),
      createdAt: prev?.createdAt || now - DAY,
      updatedAt: now,
    });
  }

  // 检查此前待举办但从当前列表中消失的宣讲会（若详情页未锁登录则确认是否取消）
  for (const prev of baseData.talks || []) {
    const sid = String(prev.sourceId || '');
    if (!sid || seenSid.has(sid)) continue;
    if (!detailLoginLocked && prev.endTime >= now - 2 * DAY) {
      try {
        const dHtml = await fetchHtml(`/teachin/view/id/${sid}`, {
          ua: MOBILE_UA,
          timeoutMs: 6000,
          retries: 1,
        });
        const det = parseMobileTeachinDetail(dHtml, sid);
        if (det.isCancelled) {
          talks.push({
            ...prev,
            status: 'cancelled',
            isCancelled: true,
            cancelReason: det.cancelReason || '企业申请取消',
            positions: det.positions.length ? det.positions : (prev.positions || []),
            announcement: det.announcement || prev.announcement,
            updatedAt: now,
          });
          seenSid.add(sid);
          continue;
        }
      } catch (err) {
        if (err?.code === 'LOGIN_REQUIRED') {
          detailLoginLocked = true;
        }
        if (prev.isCancelled) {
          talks.push(prev);
          seenSid.add(sid);
          continue;
        }
      }
    }
    if (prev.isCancelled && prev.endTime >= now - 2 * DAY && !seenSid.has(sid)) {
      talks.push(prev);
      seenSid.add(sid);
    }
  }

  // 若新抓取数量不足 26 场，补齐历史缓存并刷新状态
  if (talks.length < 26) {
    const sortedPrev = [...(baseData.talks || [])].sort((a, b) => Number(b.startTime) - Number(a.startTime));
    for (const prev of sortedPrev) {
      if (talks.length >= 26) break;
      const sid = String(prev.sourceId || '');
      if (!sid || seenSid.has(sid)) continue;
      seenSid.add(sid);
      talks.push({
        ...prev,
        status: prev.isCancelled ? 'cancelled' : (Number(prev.endTime) < now ? 'expired' : 'published'),
      });
    }
  }

  talks.sort((a, b) => b.startTime - a.startTime);

  // 合并双选会（优先公开日历 -> 移动首页 -> 旧列表 -> 缓存）
  const fairCandidates = [
    ...calParsed.jobfairs,
    ...(mobileHomeHtml ? parseMobileHomeJobfairs(mobileHomeHtml) : []),
    ...(jfHtml ? parseMobileJobfairList(jfHtml) : []),
  ];
  const seenFairUrl = new Set();
  const mergedFairs = [];
  for (const f of fairCandidates) {
    if (!f?.url || seenFairUrl.has(f.url)) continue;
    seenFairUrl.add(f.url);
    mergedFairs.push(f);
  }
  const jobfairs = mergedFairs.length ? mergedFairs.slice(0, 12) : (baseData.jobfairs || []);

  const generatedAt = new Date(now).toISOString();
  const livePayload = balanceParens({
    ok: true,
    generatedAt,
    syncedAt: now,
    today,
    talks,
    jobfairs,
  });

  if (writeFiles) {
    const nextDemoData = balanceParens({
      ...baseData,
      generatedAt,
      today,
      talks,
      jobfairs,
    });
    fs.writeFileSync(LIVE_JSON_PATH, JSON.stringify(livePayload, null, 2) + '\n', 'utf8');
    fs.writeFileSync(DEMO_DATA_PATH, 'window.DEMO_DATA = ' + JSON.stringify(nextDemoData, null, 2) + ';\n', 'utf8');
  }

  return livePayload;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runOfficialSync({ writeFiles: true })
    .then((res) => {
      const pub = res.talks.filter((t) => t.status === 'published').length;
      const can = res.talks.filter((t) => t.isCancelled).length;
      const tag = res.preserved ? 'PRESERVED' : 'OK';
      console.log(
        `[sync-official] ${tag} at ${res.generatedAt}: total=${res.talks.length}, published=${pub}, cancelled=${can}, jobfairs=${res.jobfairs.length}`
      );
    })
    .catch((err) => {
      console.error('[sync-official] WARN (non-fatal):', err?.message || err);
      process.exit(0);
    });
}
