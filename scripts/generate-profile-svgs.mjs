import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT_DIR, "assets");

const USERNAME = "Muhammad-wasay";
const TELEMETRY_ONLY = process.argv.includes("--telemetry-only");

const FONT_SANS = `-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif`;
const FONT_MONO = `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace`;

const TOKENS = {
  dark: {
    bg: "#0D1117",
    surface: "#11161D",
    surfaceAlt: "#161C24",
    border: "#21262D",
    borderStrong: "#30363D",
    grid: "#1B212A",
    ink: "#F0F6FC",
    inkMuted: "#8B949E",
    inkSubtle: "#6E7681",
    accent: "#34D399",
    accentSoft: "#0F2E24",
    accentMid: "#10B981",
    accentDim: "#065F46",
    heatmap: ["#161B22", "#1B332B", "#0E5A43", "#10B981", "#34D399"],
    langs: ["#34D399", "#C9D1D9", "#8B949E", "#58616D", "#30363D"],
  },
  light: {
    bg: "#FFFFFF",
    surface: "#F8FAFC",
    surfaceAlt: "#F1F5F9",
    border: "#D0D7DE",
    borderStrong: "#94A3B8",
    grid: "#E5E7EB",
    ink: "#111827",
    inkMuted: "#4B5563",
    inkSubtle: "#6B7280",
    accent: "#059669",
    accentSoft: "#D1FAE5",
    accentMid: "#10B981",
    accentDim: "#6EE7B7",
    heatmap: ["#EDF1F5", "#A7F3D0", "#34D399", "#10B981", "#059669"],
    langs: ["#059669", "#1F2937", "#6B7280", "#9CA3AF", "#CBD5E1"],
  },
};

const REDUCED_MOTION_CSS = `
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation: none !important;
  }
}`;

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmtNum(n) {
  return Number(n).toLocaleString("en-US");
}

function formatUtcDate(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function mapGraphQLLevel(level) {
  switch (level) {
    case "FIRST_QUARTILE":
      return 1;
    case "SECOND_QUARTILE":
      return 2;
    case "THIRD_QUARTILE":
      return 3;
    case "FOURTH_QUARTILE":
      return 4;
    default:
      return 0;
  }
}

function computeStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let activeDays = 0;
  let longestStreak = 0;
  let run = 0;

  for (const day of sorted) {
    const active = day.level > 0 || (day.count !== undefined && day.count > 0);
    if (active) {
      activeDays += 1;
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 0;
    }
  }

  let currentStreak = 0;
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const day = sorted[i];
    const active = day.level > 0 || (day.count !== undefined && day.count > 0);
    if (active) {
      currentStreak += 1;
    } else if (i === sorted.length - 1) {
      continue;
    } else {
      break;
    }
  }

  return { sorted, activeDays, longestStreak, currentStreak };
}

function normalizePercentages(entries) {
  const sorted = [...entries]
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);

  const total = sorted.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) return [];

  const exact = sorted.map((item) => ({
    name: item.name,
    raw: (item.value / total) * 100,
    pct: Math.floor(((item.value / total) * 100) * 10) / 10,
  }));

  const currentSum = exact.reduce((sum, item) => sum + item.pct, 0);
  const diff = Math.round((100 - currentSum) * 10) / 10;
  if (exact.length > 0 && Math.abs(diff) > 0) {
    exact[0].pct = Math.max(0.1, Math.round((exact[0].pct + diff) * 10) / 10);
  }

  return exact.map((item) => ({
    name: item.name,
    pct: item.pct,
    ratio: item.raw / 100,
  }));
}

async function fetchViaGraphQL(username, token) {
  const query = `
    query ProfileTelemetry($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                contributionLevel
              }
            }
          }
        }
        repositories(
          first: 100
          ownerAffiliations: OWNER
          isFork: false
          privacy: PUBLIC
        ) {
          totalCount
          nodes {
            stargazerCount
            languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node {
                  name
                }
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "muhammad-wasay-profile-generator",
    },
    body: JSON.stringify({ query, variables: { login: username } }),
  });

  if (!res.ok) {
    throw new Error(`GraphQL request failed with HTTP ${res.status}`);
  }

  const json = await res.json();
  if (json.errors && json.errors.length > 0) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data?.user;
  if (!user) {
    throw new Error(`GraphQL returned no user data for ${username}`);
  }

  const calendar = user.contributionsCollection.contributionCalendar;
  const rawDays = calendar.weeks.flatMap((week) =>
    week.contributionDays.map((day) => ({
      date: day.date,
      count: day.contributionCount,
      level: mapGraphQLLevel(day.contributionLevel),
    }))
  );

  const { sorted, activeDays, longestStreak, currentStreak } = computeStreaks(rawDays);

  const langBytes = new Map();
  let stars = 0;
  for (const repo of user.repositories.nodes || []) {
    stars += repo.stargazerCount || 0;
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node?.name;
      const size = edge.size || 0;
      if (!name || size <= 0) continue;
      langBytes.set(name, (langBytes.get(name) || 0) + size);
    }
  }

  const languages = normalizePercentages(
    Array.from(langBytes.entries()).map(([name, value]) => ({ name, value }))
  );

  return {
    source: "graphql",
    languageMetricLabel: "by bytes",
    syncedAt: formatUtcDate(),
    totalContributions: calendar.totalContributions,
    publicRepos: user.repositories.totalCount,
    stars,
    activeDays,
    currentStreak,
    longestStreak,
    days: sorted,
    languages,
  };
}

function parseContributionCells(html) {
  const cells = [];
  const tdRegex = /<td\b[^>]*>/gi;
  let match;
  while ((match = tdRegex.exec(html)) !== null) {
    const tag = match[0];
    const dateMatch = tag.match(/\bdata-date="(\d{4}-\d{2}-\d{2})"/i);
    const levelMatch = tag.match(/\bdata-level="([0-4])"/i);
    if (dateMatch && levelMatch) {
      cells.push({
        date: dateMatch[1],
        level: Number(levelMatch[1]),
      });
    }
  }

  const unique = new Map();
  for (const cell of cells) {
    unique.set(cell.date, cell);
  }
  return Array.from(unique.values());
}

function parseRepoPage(html) {
  const counterMatch = html.match(
    /tab=repositories"[^>]*>[\s\S]*?<span[^>]*class="Counter"[^>]*>\s*([\d,]+)\s*<\/span>/i
  );
  const publicReposCount = counterMatch ? Number(counterMatch[1].replace(/,/g, "")) : null;

  const langRegex = /itemprop="programmingLanguage">\s*([^<]+?)\s*<\/span>/gi;
  const languages = [];
  let m;
  while ((m = langRegex.exec(html)) !== null) {
    languages.push(m[1].trim());
  }

  const hasNext = /rel="next"/i.test(html) || /class="next_page"[^>]*href="/i.test(html);
  const repoCardCount = (html.match(/itemprop="name codeRepository"/gi) || []).length;

  return { publicReposCount, languages, hasNext, repoCardCount };
}

async function fetchViaPublicHtml(username) {
  const headers = {
    "User-Agent": "Mozilla/5.0 (compatible; ProfileSvgGenerator/1.0)",
    Accept: "text/html",
  };

  const contribRes = await fetch(`https://github.com/users/${username}/contributions`, {
    headers,
  });
  if (!contribRes.ok) {
    throw new Error(`Contributions HTML fetch failed with HTTP ${contribRes.status}`);
  }
  const contribHtml = await contribRes.text();

  const totalMatch = contribHtml.match(/([\d,]+)\s+contributions\s+in\s+the\s+last\s+year/i)
    || contribHtml.match(/([\d,]+)\s+contributions/i);
  if (!totalMatch) {
    throw new Error("Could not parse total contributions from public HTML.");
  }
  const totalContributions = Number(totalMatch[1].replace(/,/g, ""));

  const rawDays = parseContributionCells(contribHtml);
  if (rawDays.length < 180) {
    throw new Error(`Parsed too few contribution cells (${rawDays.length}).`);
  }
  const { sorted, activeDays, longestStreak, currentStreak } = computeStreaks(rawDays);

  let publicRepos = 0;
  let totalCardCount = 0;
  const langCounts = new Map();

  for (let page = 1; page <= 5; page += 1) {
    const url = `https://github.com/${username}?page=${page}&tab=repositories&type=source`;
    const repoRes = await fetch(url, { headers });
    if (!repoRes.ok) {
      if (page === 1) {
        throw new Error(`Repositories HTML fetch failed with HTTP ${repoRes.status}`);
      }
      break;
    }
    const repoHtml = await repoRes.text();
    const parsed = parseRepoPage(repoHtml);

    if (page === 1 && parsed.publicReposCount !== null) {
      publicRepos = parsed.publicReposCount;
    }
    totalCardCount += parsed.repoCardCount;

    for (const lang of parsed.languages) {
      langCounts.set(lang, (langCounts.get(lang) || 0) + 1);
    }
    if (!parsed.hasNext || parsed.repoCardCount === 0) break;
  }

  if (publicRepos === 0) {
    const profileRes = await fetch(`https://github.com/${username}`, { headers });
    if (profileRes.ok) {
      const profileHtml = await profileRes.text();
      const parsedProfile = parseRepoPage(profileHtml);
      publicRepos = parsedProfile.publicReposCount || totalCardCount;
    } else {
      publicRepos = totalCardCount;
    }
  }

  if (publicRepos === 0) {
    throw new Error("Could not parse public repository count from public HTML.");
  }

  const languages = normalizePercentages(
    Array.from(langCounts.entries()).map(([name, value]) => ({ name, value }))
  );
  if (languages.length === 0) {
    throw new Error("Could not parse repository languages from public HTML.");
  }

  return {
    source: "public-html",
    languageMetricLabel: "by repos",
    syncedAt: formatUtcDate(),
    totalContributions,
    publicRepos,
    stars: null,
    activeDays,
    currentStreak,
    longestStreak,
    days: sorted,
    languages,
  };
}

async function fetchGitHubTelemetry(username = USERNAME) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    try {
      return await fetchViaGraphQL(username, token);
    } catch (err) {
      console.warn(`GraphQL fetch failed (${err.message}); falling back to public HTML.`);
    }
  }
  return fetchViaPublicHtml(username);
}

function isoProject(x, y, z, cx = 668, cy = 205, scale = 22) {
  const COS30 = 0.8660254037844386;
  const SIN30 = 0.5;
  return [
    +(cx + (x - y) * COS30 * scale).toFixed(2),
    +(cy + (x + y) * SIN30 * scale - z * scale).toFixed(2),
  ];
}

function pts(points) {
  return points.map(([x, y]) => `${x},${y}`).join(" ");
}

function drawIsoLine(a, b, attrs) {
  return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" ${attrs} />`;
}

function renderCornerTicks(width, height, color) {
  const m = 12;
  const s = 4;
  const corners = [
    [m, m],
    [width - m, m],
    [m, height - m],
    [width - m, height - m],
  ];
  return corners
    .map(
      ([x, y]) =>
        `<line x1="${x - s}" y1="${y}" x2="${x + s}" y2="${y}" stroke="${color}" stroke-width="1" />` +
        `<line x1="${x}" y1="${y - s}" x2="${x}" y2="${y + s}" stroke="${color}" stroke-width="1" />`
    )
    .join("\n  ");
}

function renderIsometricMonolith(t) {
  const p = (x, y, z) => isoProject(x, y, z, 668, 206, 22);

  // Tier 1: Systems Grid Base (z = 0, slab thickness 0.28)
  const bSize = 3;
  const bZ = 0;
  const bThick = -0.28;
  const bTop = [p(-bSize, -bSize, bZ), p(bSize, -bSize, bZ), p(bSize, bSize, bZ), p(-bSize, bSize, bZ)];
  const bBotLeft = p(-bSize, bSize, bThick);
  const bBotFront = p(bSize, bSize, bThick);
  const bBotRight = p(bSize, -bSize, bThick);

  const gridLines = [];
  for (let i = -2; i <= 2; i += 1) {
    gridLines.push(
      drawIsoLine(p(i, -bSize, bZ), p(i, bSize, bZ), `stroke="${t.borderStrong}" stroke-width="0.9" opacity="0.55"`)
    );
    gridLines.push(
      drawIsoLine(p(-bSize, i, bZ), p(bSize, i, bZ), `stroke="${t.borderStrong}" stroke-width="0.9" opacity="0.55"`)
    );
  }

  // Tier 2: ML Stepped Topology Plate (z = 1.65) + 4 stepped data columns
  const mSize = 2.05;
  const mZ = 1.65;
  const mThick = mZ - 0.2;
  const mTop = [p(-mSize, -mSize, mZ), p(mSize, -mSize, mZ), p(mSize, mSize, mZ), p(-mSize, mSize, mZ)];
  const mBotLeft = p(-mSize, mSize, mThick);
  const mBotFront = p(mSize, mSize, mThick);
  const mBotRight = p(mSize, -mSize, mThick);

  const cols = [
    { x0: -1.35, y0: -1.15, w: 0.72, h: 0.78, accent: false },
    { x0: 0.35, y0: -1.25, w: 0.72, h: 1.25, accent: false },
    { x0: -1.2, y0: 0.38, w: 0.72, h: 1.02, accent: false },
    { x0: 0.45, y0: 0.32, w: 0.72, h: 1.58, accent: true },
  ];

  const colSvg = cols
    .map((c) => {
      const { x0, y0, w, h, accent } = c;
      const x1 = x0 + w;
      const y1 = y0 + w;
      const z0 = mZ;
      const z1 = mZ + h;
      const stroke = accent ? t.accent : t.borderStrong;
      const topFill = accent ? t.accentSoft : t.surfaceAlt;
      const sideFillA = accent ? t.surface : t.bg;
      const sideFillB = accent ? t.surfaceAlt : t.surface;

      const top = [p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)];
      const leftFace = [p(x0, y1, z0), p(x1, y1, z0), p(x1, y1, z1), p(x0, y1, z1)];
      const rightFace = [p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1)];

      return `
        <polygon points="${pts(leftFace)}" fill="${sideFillA}" stroke="${stroke}" stroke-width="1" stroke-linejoin="round" />
        <polygon points="${pts(rightFace)}" fill="${sideFillB}" stroke="${stroke}" stroke-width="1" stroke-linejoin="round" />
        <polygon points="${pts(top)}" fill="${topFill}" stroke="${stroke}" stroke-width="1.1" stroke-linejoin="round" />`;
    })
    .join("");

  // Tier 3: Godot 3D Viewport Cube (z = 3.7, height = 2.25)
  const cS = 1.2;
  const cZ0 = 3.7;
  const cZ1 = cZ0 + 2.2;
  const c000 = p(-cS, -cS, cZ0);
  const c100 = p(cS, -cS, cZ0);
  const c110 = p(cS, cS, cZ0);
  const c010 = p(-cS, cS, cZ0);
  const c001 = p(-cS, -cS, cZ1);
  const c101 = p(cS, -cS, cZ1);
  const c111 = p(cS, cS, cZ1);
  const c011 = p(-cS, cS, cZ1);

  // Inner floating octahedron core beacon
  const cz = (cZ0 + cZ1) / 2;
  const cr = 0.44;
  const oTop = p(0, 0, cz + cr * 1.15);
  const oBot = p(0, 0, cz - cr * 1.15);
  const oN = p(-cr, -cr, cz);
  const oE = p(cr, -cr, cz);
  const oS = p(cr, cr, cz);
  const oW = p(-cr, cr, cz);

  // Vertical dashed alignment guides between tiers
  const guides = [
    drawIsoLine(p(-mSize, mSize, bZ), p(-mSize, mSize, cZ0), `stroke="${t.borderStrong}" stroke-width="0.9" stroke-dasharray="2.5 3.5" opacity="0.34"`),
    drawIsoLine(p(mSize, -mSize, bZ), p(mSize, -mSize, cZ0), `stroke="${t.borderStrong}" stroke-width="0.9" stroke-dasharray="2.5 3.5" opacity="0.34"`),
    drawIsoLine(p(mSize, mSize, bZ), p(mSize, mSize, mThick), `stroke="${t.borderStrong}" stroke-width="0.9" stroke-dasharray="2.5 3.5" opacity="0.28"`),
  ].join("\n    ");

  return `
  <g id="isometric-monolith">
    ${guides}

    <g class="float-base">
      <polygon points="${pts([bTop[3], bTop[2], bBotFront, bBotLeft])}" fill="${t.bg}" stroke="${t.borderStrong}" stroke-width="1.2" stroke-linejoin="round" />
      <polygon points="${pts([bTop[1], bTop[2], bBotFront, bBotRight])}" fill="${t.surfaceAlt}" stroke="${t.borderStrong}" stroke-width="1.2" stroke-linejoin="round" />
      <polygon points="${pts(bTop)}" fill="${t.surface}" stroke="${t.borderStrong}" stroke-width="1.25" stroke-linejoin="round" />
      ${gridLines.join("\n      ")}
      <polyline points="${pts([bTop[3], bTop[2], bTop[1]])}" fill="none" stroke="${t.ink}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" opacity="0.45" />
    </g>

    <g class="float-mid">
      <polygon points="${pts([mTop[3], mTop[2], mBotFront, mBotLeft])}" fill="${t.bg}" stroke="${t.borderStrong}" stroke-width="1.1" stroke-linejoin="round" />
      <polygon points="${pts([mTop[1], mTop[2], mBotFront, mBotRight])}" fill="${t.surfaceAlt}" stroke="${t.borderStrong}" stroke-width="1.1" stroke-linejoin="round" />
      <polygon points="${pts(mTop)}" fill="${t.surface}" stroke="${t.borderStrong}" stroke-width="1.15" stroke-linejoin="round" />
      ${colSvg}
    </g>

    <g class="float-top">
      <!-- Cube back dashed edges -->
      ${drawIsoLine(c000, c100, `stroke="${t.inkSubtle}" stroke-width="1" stroke-dasharray="3 3" opacity="0.45"`)}
      ${drawIsoLine(c000, c010, `stroke="${t.inkSubtle}" stroke-width="1" stroke-dasharray="3 3" opacity="0.45"`)}
      ${drawIsoLine(c000, c001, `stroke="${t.inkSubtle}" stroke-width="1" stroke-dasharray="3 3" opacity="0.45"`)}

      <!-- Subtle translucent inner cube tint -->
      <polygon points="${pts([c001, c101, c111, c011])}" fill="${t.surfaceAlt}" opacity="0.32" />

      <!-- Floating emerald octahedron core -->
      <g class="beacon-pulse">
        <polygon points="${pts([oTop, oW, oS])}" fill="${t.accentSoft}" stroke="${t.accent}" stroke-width="1.1" stroke-linejoin="round" opacity="0.88" />
        <polygon points="${pts([oTop, oS, oE])}" fill="${t.accent}" stroke="${t.accent}" stroke-width="1.1" stroke-linejoin="round" opacity="0.32" />
        <polygon points="${pts([oBot, oW, oS])}" fill="${t.accentDim}" stroke="${t.accent}" stroke-width="1" stroke-linejoin="round" opacity="0.42" />
        <polygon points="${pts([oBot, oS, oE])}" fill="${t.accentSoft}" stroke="${t.accent}" stroke-width="1" stroke-linejoin="round" opacity="0.65" />
        <polygon points="${pts([oTop, oN, oE, oS, oW])}" fill="none" stroke="${t.accent}" stroke-width="0.9" stroke-linejoin="round" opacity="0.7" />
        ${drawIsoLine(oTop, oBot, `stroke="${t.accent}" stroke-width="0.9" opacity="0.6"`)}
      </g>

      <!-- Cube outer crisp wireframe -->
      <polygon points="${pts([c001, c101, c111, c011])}" fill="none" stroke="${t.ink}" stroke-width="1.25" stroke-linejoin="round" />
      <polyline points="${pts([c010, c110, c100])}" fill="none" stroke="${t.ink}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" />
      ${drawIsoLine(c010, c011, `stroke="${t.ink}" stroke-width="1.25" stroke-linecap="round"`)}
      ${drawIsoLine(c110, c111, `stroke="${t.ink}" stroke-width="1.25" stroke-linecap="round"`)}
      ${drawIsoLine(c100, c101, `stroke="${t.ink}" stroke-width="1.25" stroke-linecap="round"`)}

      <!-- Single emerald focal ridge -->
      ${drawIsoLine(c111, c110, `stroke="${t.accent}" stroke-width="1.6" stroke-linecap="round"`)}
      <circle cx="${c111[0]}" cy="${c111[1]}" r="2.6" fill="${t.accent}" />
    </g>
  </g>`;
}

function renderHero(theme) {
  const t = TOKENS[theme];
  const width = 840;
  const height = 316;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Muhammad Wasay — Full stack systems, machine learning models, and 3D worlds built in Godot">
  <defs>
    <pattern id="dotGrid-${theme}" width="20" height="20" patternUnits="userSpaceOnUse">
      <circle cx="1.5" cy="1.5" r="0.85" fill="${t.grid}" />
    </pattern>
  </defs>
  <style><![CDATA[
    .sans { font-family: ${FONT_SANS}; }
    .mono { font-family: ${FONT_MONO}; }
    @keyframes floatBase {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-2.5px); }
    }
    @keyframes floatMid {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-4px); }
    }
    @keyframes floatTop {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-5.5px); }
    }
    @keyframes pulseBeacon {
      0%, 100% { opacity: 0.72; }
      50% { opacity: 1; }
    }
    .float-base { animation: floatBase 7s ease-in-out infinite; }
    .float-mid { animation: floatMid 6s ease-in-out infinite 0.5s; }
    .float-top { animation: floatTop 5.5s ease-in-out infinite 0.2s; }
    .beacon-pulse { animation: pulseBeacon 3.2s ease-in-out infinite; }
    ${REDUCED_MOTION_CSS}
  ]]></style>

  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${t.surface}" stroke="${t.border}" />
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="11" fill="url(#dotGrid-${theme})" opacity="0.65" />
  ${renderCornerTicks(width, height, t.borderStrong)}

  <!-- Subtle vertical rule separating editorial text and isometric plate -->
  <line x1="506" y1="28" x2="506" y2="288" stroke="${t.border}" stroke-width="1" />

  <!-- Top metadata -->
  <text x="44" y="47" class="mono" font-size="12" fill="${t.inkSubtle}">Karachi, Pakistan</text>
  <line x1="176" y1="36" x2="176" y2="49" stroke="${t.borderStrong}" stroke-width="1" />
  <text x="188" y="47" class="mono" font-size="12" fill="${t.inkSubtle}">NEDUET CSIT</text>

  <!-- Display Name -->
  <text x="44" y="102" class="sans" font-size="42" font-weight="700" letter-spacing="-1.2" fill="${t.ink}">Muhammad Wasay</text>
  <rect x="44" y="119" width="40" height="2.5" rx="1.25" fill="${t.accent}" />

  <!-- Declarative 2-line intro -->
  <text x="44" y="153" class="sans" font-size="15" fill="${t.inkMuted}">Full stack systems, machine learning models,</text>
  <text x="44" y="175" class="sans" font-size="15" fill="${t.inkMuted}">and 3D worlds built in Godot.</text>

  <!-- Discipline Index -->
  <g transform="translate(44, 206)">
    <rect x="0" y="-1" width="2" height="14" rx="1" fill="${t.accent}" />
    <text x="10" y="10" class="mono" font-size="11.5" fill="${t.accent}">01</text>
    <text x="36" y="10" class="sans" font-size="12.5" font-weight="600" fill="${t.ink}">Full stack</text>
    <text x="148" y="10" class="mono" font-size="11" fill="${t.inkSubtle}">TypeScript, React, FastAPI, Node.js</text>
  </g>
  <line x1="44" y1="227" x2="474" y2="227" stroke="${t.border}" stroke-width="1" />

  <g transform="translate(44, 236)">
    <rect x="0" y="-1" width="2" height="14" rx="1" fill="${t.borderStrong}" />
    <text x="10" y="10" class="mono" font-size="11.5" fill="${t.inkSubtle}">02</text>
    <text x="36" y="10" class="sans" font-size="12.5" font-weight="600" fill="${t.ink}">Machine learning</text>
    <text x="148" y="10" class="mono" font-size="11" fill="${t.inkSubtle}">${escapeXml("Python, Scikit-Learn, Valuation & Telemetry")}</text>
  </g>
  <line x1="44" y1="257" x2="474" y2="257" stroke="${t.border}" stroke-width="1" />

  <g transform="translate(44, 266)">
    <rect x="0" y="-1" width="2" height="14" rx="1" fill="${t.borderStrong}" />
    <text x="10" y="10" class="mono" font-size="11.5" fill="${t.inkSubtle}">03</text>
    <text x="36" y="10" class="sans" font-size="12.5" font-weight="600" fill="${t.ink}">Indie games</text>
    <text x="148" y="10" class="mono" font-size="11" fill="${t.inkSubtle}">Godot 4, GDScript, Jolt 3D, GDShader</text>
  </g>

  ${renderIsometricMonolith(t)}

  <!-- Quiet coordinate footer -->
  <text x="808" y="297" class="mono" font-size="10.5" fill="${t.inkSubtle}" text-anchor="end">24.86 N / 67.00 E</text>
</svg>
`;
}

function renderCardGlyph(id, t) {
  if (id === "kaarwala") {
    return `
    <g transform="translate(332, 22)">
      <line x1="0" y1="42" x2="54" y2="42" stroke="${t.borderStrong}" stroke-width="1" />
      <line x1="0" y1="42" x2="0" y2="4" stroke="${t.borderStrong}" stroke-width="1" />
      <path d="M 3 36 C 14 34, 22 25, 32 18 S 45 11, 52 7" fill="none" stroke="${t.ink}" stroke-width="1.3" stroke-linecap="round" />
      <line x1="36" y1="16" x2="36" y2="42" stroke="${t.accent}" stroke-width="1" stroke-dasharray="2 2.5" opacity="0.8" />
      <circle cx="36" cy="15.5" r="3" fill="${t.surface}" stroke="${t.accent}" stroke-width="1.5" />
    </g>`;
  }
  if (id === "forest") {
    return `
    <g transform="translate(334, 18)">
      <polygon points="27,4 48,16 48,38 27,50 6,38 6,16" fill="none" stroke="${t.ink}" stroke-width="1.2" stroke-linejoin="round" />
      <polyline points="6,16 27,28 48,16" fill="none" stroke="${t.borderStrong}" stroke-width="1.1" stroke-linejoin="round" />
      <line x1="27" y1="28" x2="27" y2="50" stroke="${t.borderStrong}" stroke-width="1.1" />
      <line x1="27" y1="4" x2="27" y2="28" stroke="${t.accent}" stroke-width="1.25" stroke-dasharray="2 2.5" opacity="0.9" />
      <circle cx="27" cy="4" r="2.8" fill="${t.accent}" />
    </g>`;
  }
  if (id === "dropframe") {
    return `
    <g transform="translate(334, 20)">
      <rect x="14" y="4" width="32" height="38" rx="1.5" fill="none" stroke="${t.borderStrong}" stroke-width="1.1" />
      <rect x="6" y="11" width="32" height="36" rx="1.5" fill="${t.surface}" stroke="${t.ink}" stroke-width="1.2" />
      <line x1="12" y1="20" x2="28" y2="20" stroke="${t.borderStrong}" stroke-width="1.2" />
      <line x1="12" y1="26" x2="32" y2="26" stroke="${t.borderStrong}" stroke-width="1" />
      <path d="M 38 41 L 38 47 L 32 47" fill="none" stroke="${t.accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="46" cy="4" r="2.4" fill="${t.accent}" />
    </g>`;
  }
  return `
  <g transform="translate(332, 22)">
    <line x1="0" y1="40" x2="54" y2="40" stroke="${t.borderStrong}" stroke-width="1" />
    <polyline points="2,32 11,32 16,24 22,34 29,12 36,28 42,20 47,26 54,26" fill="none" stroke="${t.ink}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
    <line x1="29" y1="4" x2="29" y2="12" stroke="${t.accent}" stroke-width="1.4" stroke-linecap="round" />
    <circle cx="29" cy="12" r="2.8" fill="${t.accent}" />
  </g>`;
}

const PROJECTS = [
  {
    id: "kaarwala",
    index: "01",
    title: "KaarWala",
    line1: "Fair market used-car valuation engine",
    line2: "for Pakistan.",
    proof: "95.26% Val R\u00B2  |  8.55% OLX MAPE  |  10,589 ads",
    stack: "Python, Scikit-Learn, FastAPI, Streamlit",
  },
  {
    id: "forest",
    index: "02",
    title: "Lost in the Forest",
    line1: "3D third-person story-driven survival",
    line2: "adventure built in Godot Engine 4.",
    proof: "Godot 4.7+  |  Jolt 3D  |  Forward+ / D3D12",
    stack: "Godot Engine, GDScript, GDShader",
  },
  {
    id: "dropframe",
    index: "03",
    title: "DROPFRAME",
    line1: "Editorial poster studio with vector",
    line2: "typography and AI remixing.",
    proof: "Layer editor  |  24 blueprints  |  Workers AI",
    stack: "React 19, TypeScript, Fabric.js, Supabase",
  },
  {
    id: "framepulse",
    index: "04",
    title: "FramePulse",
    line1: "Game performance telemetry and",
    line2: "moderated review analytics suite.",
    proof: "Java 17 HttpServer  |  Swing GUI  |  React 18",
    stack: "Java, React, Tailwind CSS, GSAP",
  },
];

function renderProjectCard(project, theme) {
  const t = TOKENS[theme];
  const width = 412;
  const height = 204;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(project.title)} — ${escapeXml(project.line1)} ${escapeXml(project.line2)}">
  <style><![CDATA[
    .sans { font-family: ${FONT_SANS}; }
    .mono { font-family: ${FONT_MONO}; }
  ]]></style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${t.surface}" stroke="${t.border}" />
  <rect x="24" y="24" width="22" height="2" rx="1" fill="${t.accent}" />
  <text x="24" y="45" class="mono" font-size="11.5" fill="${t.inkSubtle}">${escapeXml(project.index)}</text>

  ${renderCardGlyph(project.id, t)}

  <text x="24" y="75" class="sans" font-size="20" font-weight="700" letter-spacing="-0.4" fill="${t.ink}">${escapeXml(project.title)}</text>
  <text x="24" y="100" class="sans" font-size="13.5" fill="${t.inkMuted}">${escapeXml(project.line1)}</text>
  <text x="24" y="119" class="sans" font-size="13.5" fill="${t.inkMuted}">${escapeXml(project.line2)}</text>

  <line x1="24" y1="138" x2="388" y2="138" stroke="${t.border}" stroke-width="1" />

  <text x="24" y="159" class="mono" font-size="11" fill="${t.ink}">${escapeXml(project.proof)}</text>
  <text x="24" y="180" class="mono" font-size="10.5" fill="${t.inkSubtle}">${escapeXml(project.stack)}</text>
</svg>
`;
}

function buildHeatmapColumns(days, weeksCount = 26) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const lastDay = sorted[sorted.length - 1];
  const lastDate = new Date(`${lastDay.date}T00:00:00Z`);
  const lastWeekday = lastDate.getUTCDay(); // 0=Sun..6=Sat

  // Align end of grid to the Saturday of the current week
  const endDate = new Date(lastDate);
  endDate.setUTCDate(endDate.getUTCDate() + (6 - lastWeekday));

  const startDate = new Date(endDate);
  startDate.setUTCDate(startDate.getUTCDate() - (weeksCount * 7 - 1));

  const byDate = new Map(sorted.map((d) => [d.date, d]));
  const columns = [];
  const cursor = new Date(startDate);

  for (let w = 0; w < weeksCount; w += 1) {
    const col = [];
    for (let d = 0; d < 7; d += 1) {
      const iso = cursor.toISOString().slice(0, 10);
      const entry = byDate.get(iso);
      const isFuture = cursor > lastDate;
      col.push({
        date: iso,
        level: entry ? entry.level : 0,
        isFuture,
        month: cursor.getUTCMonth(),
        dayOfMonth: cursor.getUTCDate(),
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    columns.push(col);
  }

  return columns;
}

function renderTelemetry(data, theme) {
  const t = TOKENS[theme];
  const width = 840;
  const height = 284;

  const metrics = [
    { label: "Contributions (12m)", value: fmtNum(data.totalContributions), sub: "" },
    { label: "Public repositories", value: fmtNum(data.publicRepos), sub: "" },
    { label: "Active days (12m)", value: fmtNum(data.activeDays), sub: "" },
    { label: "Current streak", value: `${data.currentStreak}d`, sub: `Best ${data.longestStreak}d` },
  ];

  const metricsSvg = metrics
    .map((m, idx) => {
      const xStart = idx * 210;
      const divider =
        idx > 0
          ? `<line x1="${xStart}" y1="48" x2="${xStart}" y2="118" stroke="${t.border}" stroke-width="1" />`
          : "";
      const valX = xStart + 28;
      const subSvg = m.sub
        ? `<text x="${valX + (m.value.length > 2 ? 58 : 46)}" y="97" class="mono" font-size="11" fill="${t.inkSubtle}">${escapeXml(m.sub)}</text>`
        : "";
      return `
  ${divider}
  <text x="${valX}" y="70" class="sans" font-size="11.5" fill="${t.inkSubtle}">${escapeXml(m.label)}</text>
  <text x="${valX}" y="98" class="sans" font-size="24" font-weight="700" letter-spacing="-0.6" fill="${t.ink}">${escapeXml(m.value)}</text>
  ${subSvg}`;
    })
    .join("");

  // 26-week contribution heatmap
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const columns = buildHeatmapColumns(data.days, 26);
  const cellSize = 13;
  const cellGap = 3.5;
  const step = cellSize + cellGap;
  const gridX = 43;
  const gridY = 154;

  // Find latest active day for subtle pulse highlight
  let latestActiveDate = null;
  for (let w = columns.length - 1; w >= 0 && !latestActiveDate; w -= 1) {
    for (let r = 6; r >= 0; r -= 1) {
      const cell = columns[w][r];
      if (!cell.isFuture && cell.level > 0) {
        latestActiveDate = cell.date;
        break;
      }
    }
  }

  const monthLabels = [];
  let prevMonthCol = -10;
  let lastLabeledMonth = -1;
  for (let w = 0; w < columns.length; w += 1) {
    const validCells = columns[w].filter((c) => !c.isFuture);
    if (validCells.length === 0) continue;
    const monthStartCell = validCells.find((c) => c.dayOfMonth === 1);
    const targetCell = monthStartCell || (w === 0 ? validCells[0] : null);
    if (targetCell && targetCell.month !== lastLabeledMonth && w - prevMonthCol >= 3) {
      monthLabels.push(
        `<text x="${(gridX + w * step).toFixed(1)}" y="143" class="mono" font-size="10.5" fill="${t.inkSubtle}">${MONTHS[targetCell.month]}</text>`
      );
      prevMonthCol = w;
      lastLabeledMonth = targetCell.month;
    }
  }

  const cellsSvg = [];
  for (let w = 0; w < columns.length; w += 1) {
    for (let r = 0; r < 7; r += 1) {
      const cell = columns[w][r];
      if (cell.isFuture) continue;
      const x = (gridX + w * step).toFixed(1);
      const y = (gridY + r * step).toFixed(1);
      const fill = t.heatmap[cell.level];
      const isLatest = cell.date === latestActiveDate;
      if (isLatest) {
        cellsSvg.push(
          `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2.5" fill="${fill}" stroke="${t.ink}" stroke-width="1" opacity="0.95"><title>${escapeXml(cell.date)}</title></rect>` +
            `<rect class="live-cell" x="${(Number(x) - 1.5).toFixed(1)}" y="${(Number(y) - 1.5).toFixed(1)}" width="${cellSize + 3}" height="${cellSize + 3}" rx="3.5" fill="none" stroke="${t.accent}" stroke-width="1" />`
        );
      } else {
        cellsSvg.push(
          `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2.5" fill="${fill}"><title>${escapeXml(cell.date)}</title></rect>`
        );
      }
    }
  }

  // Languages panel
  const barX = 536;
  const barY = 160;
  const barW = 276;
  const barH = 8;

  let cursorX = barX;
  const barSegments = data.languages
    .map((lang, idx) => {
      const segW =
        idx === data.languages.length - 1
          ? Math.max(0, barX + barW - cursorX)
          : Math.max(2, lang.ratio * barW);
      const seg = `<rect x="${cursorX.toFixed(1)}" y="${barY}" width="${segW.toFixed(1)}" height="${barH}" fill="${t.langs[idx] || t.borderStrong}" />`;
      cursorX += segW;
      return seg;
    })
    .join("");

  const langRows = data.languages
    .map((lang, idx) => {
      const y = 190 + idx * 18;
      const swatch = t.langs[idx] || t.borderStrong;
      return `
  <rect x="${barX}" y="${y - 8}" width="8" height="8" rx="2" fill="${swatch}" />
  <text x="${barX + 16}" y="${y}" class="sans" font-size="12" fill="${t.ink}">${escapeXml(lang.name)}</text>
  <text x="${barX + barW}" y="${y}" class="mono" font-size="11.5" fill="${t.inkMuted}" text-anchor="end">${lang.pct.toFixed(1)}%</text>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Live GitHub telemetry: ${fmtNum(data.totalContributions)} contributions in the last 12 months, ${fmtNum(data.publicRepos)} public repositories, ${fmtNum(data.activeDays)} active days, ${data.currentStreak} day current streak">
  <defs>
    <clipPath id="langBarClip-${theme}">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4" />
    </clipPath>
  </defs>
  <style><![CDATA[
    .sans { font-family: ${FONT_SANS}; }
    .mono { font-family: ${FONT_MONO}; }
    @keyframes pulseRing {
      0%, 100% { opacity: 0.25; }
      50% { opacity: 0.95; }
    }
    .live-pulse { animation: pulseRing 2.6s ease-in-out infinite; }
    .live-cell { animation: pulseRing 3s ease-in-out infinite; }
    ${REDUCED_MOTION_CSS}
  ]]></style>

  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${t.surface}" stroke="${t.border}" />

  <!-- Header -->
  <text x="28" y="30" class="sans" font-size="13.5" font-weight="600" fill="${t.ink}">Live GitHub telemetry</text>
  <circle class="live-pulse" cx="${width - 178}" cy="26" r="5" fill="none" stroke="${t.accent}" stroke-width="1.2" />
  <circle cx="${width - 178}" cy="26" r="2.2" fill="${t.accent}" />
  <text x="${width - 28}" y="30" class="mono" font-size="11" fill="${t.inkSubtle}" text-anchor="end">Synced ${escapeXml(data.syncedAt)} UTC</text>

  <line x1="0" y1="48" x2="${width}" y2="48" stroke="${t.border}" stroke-width="1" />
  ${metricsSvg}
  <line x1="0" y1="118" x2="${width}" y2="118" stroke="${t.border}" stroke-width="1" />

  <!-- Left: 26-week contribution matrix -->
  ${monthLabels.join("\n  ")}
  ${cellsSvg.join("\n  ")}

  <!-- Divider -->
  <line x1="512" y1="118" x2="512" y2="${height}" stroke="${t.border}" stroke-width="1" />

  <!-- Right: Languages -->
  <text x="${barX}" y="143" class="sans" font-size="12" font-weight="600" fill="${t.ink}">Languages</text>
  <text x="${barX + barW}" y="143" class="mono" font-size="10.5" fill="${t.inkSubtle}" text-anchor="end">${escapeXml(data.languageMetricLabel)}</text>
  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4" fill="${t.surfaceAlt}" />
  <g clip-path="url(#langBarClip-${theme})">
    ${barSegments}
  </g>
  ${langRows}
</svg>
`;
}

function renderStack(theme) {
  const t = TOKENS[theme];
  const width = 840;
  const height = 134;

  const cols = [
    {
      title: "Systems and web",
      line1: "TypeScript, React, Next.js, Vite",
      line2: "Node.js, FastAPI, Java, Supabase",
      accent: true,
    },
    {
      title: "Machine learning",
      line1: "Python, Scikit-Learn, Pandas",
      line2: "Valuation models, A* & DP, Telemetry",
      accent: false,
    },
    {
      title: "3D and indie games",
      line1: "Godot 4, GDScript, GDShader",
      line2: "Jolt 3D, C++, C#, Git, Docker, Linux",
      accent: false,
    },
  ];

  const colSvg = cols
    .map((col, idx) => {
      const x = idx * 280;
      const divider =
        idx > 0
          ? `<line x1="${x}" y1="0" x2="${x}" y2="${height}" stroke="${t.border}" stroke-width="1" />`
          : "";
      const barColor = col.accent ? t.accent : t.borderStrong;
      return `
  ${divider}
  <rect x="${x + 28}" y="26" width="18" height="2" rx="1" fill="${barColor}" />
  <text x="${x + 28}" y="52" class="sans" font-size="14" font-weight="600" fill="${t.ink}">${escapeXml(col.title)}</text>
  <text x="${x + 28}" y="80" class="mono" font-size="11" fill="${t.inkMuted}">${escapeXml(col.line1)}</text>
  <text x="${x + 28}" y="102" class="mono" font-size="11" fill="${t.inkSubtle}">${escapeXml(col.line2)}</text>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Technical stack across systems and web, machine learning, and 3D indie games">
  <style><![CDATA[
    .sans { font-family: ${FONT_SANS}; }
    .mono { font-family: ${FONT_MONO}; }
  ]]></style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${t.surface}" stroke="${t.border}" />
  ${colSvg}
</svg>
`;
}

const BUTTONS = [
  {
    id: "btn-github",
    label: "GitHub",
    sublabel: "@Muhammad-wasay",
    isAccent: false,
    icon: (color) =>
      `<path d="M12 2.2c-5.4 0-9.8 4.4-9.8 9.8 0 4.3 2.8 8 6.7 9.3.5.1.7-.2.7-.5v-1.7c-2.7.6-3.3-1.2-3.3-1.2-.4-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.2-4.5-1.1-4.5-4.9 0-1.1.4-2 1-2.7-.1-.2-.4-1.2.1-2.6 0 0 .8-.3 2.7 1a9.4 9.4 0 0 1 4.9 0c1.9-1.3 2.7-1 2.7-1 .5 1.4.2 2.4.1 2.6.6.7 1 1.6 1 2.7 0 3.8-2.3 4.7-4.5 4.9.4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5 3.9-1.3 6.7-5 6.7-9.3 0-5.4-4.4-9.8-9.8-9.8z" fill="${color}" />`,
  },
  {
    id: "btn-linkedin",
    label: "LinkedIn",
    sublabel: "muhammad-wasay-rafiq",
    isAccent: false,
    icon: (color) =>
      `<rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="${color}" stroke-width="1.6" />` +
      `<circle cx="7.8" cy="8.2" r="1.1" fill="${color}" />` +
      `<line x1="7.8" y1="11" x2="7.8" y2="16.8" stroke="${color}" stroke-width="1.6" stroke-linecap="round" />` +
      `<path d="M12 16.8v-3.5c0-1.4.9-2.3 2.2-2.3 1.3 0 2 .9 2 2.3v3.5" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" />` +
      `<line x1="12" y1="11" x2="12" y2="16.8" stroke="${color}" stroke-width="1.6" stroke-linecap="round" />`,
  },
  {
    id: "btn-email",
    label: "Email",
    sublabel: "wasayrafiq6@gmail.com",
    isAccent: false,
    icon: (color) =>
      `<rect x="2.8" y="5.2" width="18.4" height="13.6" rx="2.2" fill="none" stroke="${color}" stroke-width="1.6" />` +
      `<polyline points="3.5,6.5 12,13 20.5,6.5" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />`,
  },
  {
    id: "btn-kaarwala",
    label: "KaarWala Live",
    sublabel: "kaarwala.streamlit.app",
    isAccent: true,
    icon: (color) =>
      `<path d="M7 17L17 7M17 7H9.5M17 7v7.5" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />`,
  },
];

function renderButton(btn, theme) {
  const t = TOKENS[theme];
  const width = 202;
  const height = 44;
  const fill = btn.isAccent ? t.accentSoft : t.surface;
  const stroke = btn.isAccent ? t.accent : t.border;
  const labelColor = btn.isAccent ? t.accent : t.ink;
  const subColor = btn.isAccent ? t.inkMuted : t.inkSubtle;
  const iconColor = btn.isAccent ? t.accent : t.inkMuted;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(btn.label)}: ${escapeXml(btn.sublabel)}">
  <style><![CDATA[
    .sans { font-family: ${FONT_SANS}; }
    .mono { font-family: ${FONT_MONO}; }
  ]]></style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="10" fill="${fill}" stroke="${stroke}" />
  <g transform="translate(13, 13) scale(0.75)">
    ${btn.icon(iconColor)}
  </g>
  <text x="39" y="19" class="sans" font-size="12" font-weight="600" fill="${labelColor}">${escapeXml(btn.label)}</text>
  <text x="39" y="33" class="mono" font-size="10" fill="${subColor}">${escapeXml(btn.sublabel)}</text>
</svg>
`;
}

async function writeAsset(filename, content) {
  const fullPath = path.join(ASSETS_DIR, filename);
  await fs.writeFile(fullPath, content, "utf8");
  return filename;
}

async function main() {
  await fs.mkdir(ASSETS_DIR, { recursive: true });
  const written = [];

  console.log(`Fetching real GitHub telemetry for ${USERNAME}...`);
  const telemetry = await fetchGitHubTelemetry(USERNAME);
  console.log(
    `Telemetry fetched (${telemetry.source}): ${telemetry.totalContributions} contributions, ${telemetry.publicRepos} public repos, ${telemetry.activeDays} active days, ${telemetry.currentStreak}d streak (best ${telemetry.longestStreak}d)`
  );
  console.log(
    `Top languages (${telemetry.languageMetricLabel}): ${telemetry.languages
      .map((l) => `${l.name} ${l.pct.toFixed(1)}%`)
      .join(", ")}`
  );

  for (const theme of ["dark", "light"]) {
    written.push(
      await writeAsset(`telemetry-${theme}.svg`, renderTelemetry(telemetry, theme))
    );

    if (!TELEMETRY_ONLY) {
      written.push(await writeAsset(`hero-${theme}.svg`, renderHero(theme)));
      for (const project of PROJECTS) {
        written.push(
          await writeAsset(
            `card-${project.id}-${theme}.svg`,
            renderProjectCard(project, theme)
          )
        );
      }
      written.push(await writeAsset(`stack-${theme}.svg`, renderStack(theme)));
      for (const btn of BUTTONS) {
        written.push(
          await writeAsset(`${btn.id}-${theme}.svg`, renderButton(btn, theme))
        );
      }
    }
  }

  console.log(`Generated ${written.length} SVG files in assets/.`);
}

main().catch((err) => {
  console.error("Generation failed:", err);
  process.exit(1);
});
