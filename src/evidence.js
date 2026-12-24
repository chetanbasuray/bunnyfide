import { verdict } from './ai.js';

// The written list of sources we trust. Anything else is never shown or cited.
export const TRUSTED = {
  journalism: ['reuters.com', 'apnews.com', 'bbc.com', 'bbc.co.uk', 'theguardian.com', 'nytimes.com', 'washingtonpost.com', 'npr.org', 'qz.com', 'ft.com', 'bloomberg.com', 'cnn.com', 'independent.co.uk', 'voguebusiness.com', 'wwd.com', 'allure.com', 'chemistryworld.com'],
  research: ['nature.com', 'science.org', 'sciencedirect.com', 'springer.com', 'wiley.com', 'tandfonline.com', 'plos.org', 'nih.gov', 'fda.gov', 'europa.eu', 'altex.org', 'frontiersin.org', 'oecd.org'],
};
export const kindOf = (url) => {
  let h; try { h = new URL(url).hostname; } catch { return null; }
  return Object.keys(TRUSTED).find((k) => TRUSTED[k].some((d) => h === d || h.endsWith('.' + d))) ?? null;
};

export function createWeb({ key, fetch = globalThis.fetch }) {
  return {
    on: Boolean(key),
    async search(query, max = 6) {
      if (!key) return [];
      const r = await fetch('https://api.tavily.com/search', {
        method: 'POST', signal: AbortSignal.timeout(20_000),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ query, max_results: max, include_domains: Object.values(TRUSTED).flat() }),
      });
      if (!r.ok) throw new Error(`Tavily answered ${r.status}`);
      return (await r.json()).results.flatMap((x) => {
        const kind = kindOf(x.url);
        return kind ? [{ kind, title: x.title, url: x.url, publisher: new URL(x.url).hostname.replace(/^www\./, ''), excerpt: x.content.slice(0, 700) }] : [];
      });
    },
  };
}

export async function findEvidence({ brand, db, ai, web }) {
  if (!web?.on) return;
  let found = [];
  try { found = await web.search(`${brand.name} cosmetics animal testing policy`); } catch { return; } // the page history stands without it
  for (const s of found) {
    const p = await ai.decide('research', `Is this about ${brand.name} and animal testing?`, `${s.title}\n${s.excerpt}`);
    if (verdict(p) === 'yes') db.run('INSERT OR IGNORE INTO sources(slug,kind,title,url,publisher,excerpt) VALUES(?,?,?,?,?,?)', brand.slug, s.kind, s.title, s.url, s.publisher, s.excerpt);
  }
}
