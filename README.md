# Bunnyfide

Look up a makeup brand and see what it promised about animal testing, year by year.

You get a green, yellow or red light, the exact words from the brand's own website, and every time those words changed. Each quote links to the dated copy it came from. You can also ask a question and get an answer with sources, or take a photo of a product to look it up.

"Cruelty free" has [no legal definition in the US](https://www.fda.gov/cosmetics/cosmetics-labeling-claims/cruelty-freenot-tested-animals), so a brand can change what it means by the words. Old copies of its website still show what it said before.

Built for the Nebius AI Builder Hackathon.

## How a page becomes a colour

1. Common Crawl, an open web archive, gives dated copies of the brand's policy page. We use one per half year. Its index files are read directly, one request at a time.
2. Nemotron 3.5 Lightning decides whether the page is about the policy. It answers with a probability, and anything between 20% and 80% counts as unsure.
3. Nemotron 3.5 Super VL reports what the policy says and copies the exact words.
4. Code checks that those words are on the page.
5. Nemotron 3.5 Lightning checks that the words mean what the larger model reported.
6. Code picks the colour from [a fixed table](src/rules.js). No model chooses a colour.

Beside the light we show what scientists published, from Europe PMC and PubMed Central: papers with a company author that report new tests on living mammals, and what open papers by others say about the brand. They never change the light. Once a month we also read the policy on the brand's own website, following its robots.txt.

If step 2, 4 or 5 is unsure, the copy is left out. A light also needs a page from the last two years. If the newest one is older, the site shows no colour for today and says what the last known page said.

| Light | The policy says |
|---|---|
| Red | It tests on animals, or it only hopes to stop |
| Yellow | No testing, but with an exception for the law, or silent about suppliers |
| Green | No testing by the brand, its suppliers or anyone acting for it |
| No light | We found no saved page we could read |

## What runs where

All AI runs on [Nebius Token Factory](https://tokenfactory.nebius.com), called directly from [src/ai.js](src/ai.js). Every call is checked against a daily and a total budget before it is sent.

| Part | Where |
|---|---|
| Nemotron 3.5 Super VL: reads policies and product photos, writes answers | Nebius Token Factory |
| Nemotron 3.5 Lightning: quick yes or no decisions | Nebius Token Factory |
| Pages, and a copy of every finished brand | Cloudflare Workers |
| Researcher, API and SQLite database | One small virtual machine |

The researcher works through a line of brands without stopping. Brands that visitors ask for go first.

## Run it on your computer

You need Node 24 and a Token Factory key. There are no packages to install.

```sh
cp .env.example .env            # add your NEBIUS_API_KEY
node --env-file=.env src/worker.js   # the researcher, in one terminal
node --env-file=.env src/server.js   # the website, in another
```

Open http://localhost:8080. The first brand takes about half an hour, because more than 130 crawls are searched one request at a time.

`npm test` runs the tests. They need no key and no network.

## Limits

- We read what companies publish. We cannot see what happens in a laboratory.
- The darkest green means the policy names a certifier. We have not asked the certifier.
- A Leaping Bunny approval counts as covering suppliers, because its standard requires that.
- An empty year means we found no readable copy. It does not mean the page was deleted.
- We have not measured how often the AI misreads a page. Open the saved page before you rely on a colour.
- Journalism about a single brand needs a Tavily key. Without one you see the general reading list only.

## Licence

MIT. The Schibsted Grotesk font is under the [SIL Open Font License](public/fonts/OFL.txt).

## Third-party code

`public/vendor/three.js` is a minified part of [three.js](https://threejs.org) 0.188, MIT licence, in `public/vendor/three-LICENSE.txt`. It draws the lipstick trail and the rabbit in `public/trail.js`.

`data/popular.json` lists which of our brands have the most products per country in [Open Beauty Facts](https://world.openbeautyfacts.org), open data under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). `node scripts/popular.mjs` makes it again. The home page starts with one of these brands. They have no effect on any colour.
