# Bolin Zhu's portfolio

https://zhu-bolin.github.io/

![The home screen: a map of folders around a portrait, with a project log on the right](art/home.png)

A portfolio you walk through like a small file system. It holds two machine learning projects with the results drawn from their saved outputs, a field note, and an about page.

## What it does

- Seven pages on one map. Get around by clicking, tapping, arrow keys, number keys or typing.
- A terminal with files, history and tab completion. Press `/`, then try `help`, `cd fraud`, `model jsn` or `scan s`.
- Hold one of the hatched logs to read it.
- Optional sound (off by default) and four cursors.
- Respects reduced motion, and works by keyboard alone.

## Projects

**[Financial sentiment](https://zhu-bolin.github.io/#/projects/sentiment)** compares six runs on the same 339 sentences from financial news. Each square is one sentence, right or wrong. Code: [financial-llm-eval](https://github.com/zhu-bolin/financial-llm-eval)

| Command | Run | Correct of 339 | Median time |
| --- | --- | ---: | ---: |
| `model fin` | FinBERT, fine-tuned | 324 | 9 ms |
| `model dis` | DistilBERT, fine-tuned | 321 | 6 ms |
| `model gpt` | gpt-5.4-mini | 331 | 700 ms |
| `model one` | Qwen, one-line prompt | 269 | 284 ms |
| `model tun` | Qwen, tuned prompt | 309 | 560 ms |
| `model jsn` | Qwen, tuned prompt, JSON | 308 | 254 ms |

**[Fraud coverage](https://zhu-bolin.github.io/#/projects/fraud)** shows how often the right label is among the options, for all payments and for fraud alone, with one shared cutoff or a separate one for fraud. Code: [conformal-fraud-detection](https://github.com/zhu-bolin/conformal-fraud-detection)

| Command | All payments | Fraud | Fraud, next six months | Both labels | Neither label |
| --- | ---: | ---: | ---: | ---: | ---: |
| `fraud 90 shared` | 90.0% | 3.9% | 2.7% | 0.0% | 10.0% |
| `fraud 90 separate` | 90.0% | 90.1% | 87.3% | 0.0% | 9.8% |
| `fraud 95 shared` | 95.0% | 13.9% | 10.0% | 0.0% | 5.0% |
| `fraud 95 separate` | 95.0% | 95.0% | 93.1% | 0.0% | 4.4% |
| `fraud 99 shared` | 99.0% | 42.5% | 36.6% | 0.0% | 1.0% |
| `fraud 99 separate` | 99.0% | 99.1% | 98.6% | 3.8% | 0.0% |

## Run it

Plain HTML, CSS and JavaScript, with no framework, packages or build step. GitHub Pages serves this folder as it is.

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000/.

`python3 tools/export.py` writes the whole site as one offline file, `build/Bolin-Zhu-Systems-ML.html`. `python3 tools/check.py` opens the site in Chrome and checks every page, the numbers above and the terminal. It needs [Playwright](https://playwright.dev/python/).

| Path | What's there |
| --- | --- |
| `index.html`, `js/site.js` | Page text, links, folders and terminal files |
| `js/results.js`, `js/experiments.js` | Saved results and the two demos |
| `js/map.js`, `js/launch.js` | Map, page changes, terminal, sound and opening |
| `js/skins.js`, `css/cursor.css` | Cursors |
| `css/` | Colors, layout and type |
| `art/` | Full-size portrait and the picture above |
| `tools/` | Offline export, checks and the link preview image |

## Credits

Original design and interface adapted from [Kelvin Chang](https://www.kelvinchang.xyz/)'s [portfolio](https://github.com/kelvinchangw/kelvinchang). Personal content, projects and customizations by Bolin Zhu.

- Interface: the map, terminal, opening, cursors and most of the styles started from [revision 463ed28](https://github.com/kelvinchangw/kelvinchang/tree/463ed2828f667afce6da3c55b4d8524ee319a977) of his repository. That code is his and has no open-source license, so ask him before reusing it.
- Sentences: [Financial PhraseBank](https://arxiv.org/abs/1307.5336) (Malo et al.), CC BY-NC-SA 3.0. The site only stores which ones each model got right.
- Payments: [Credit Card Transactions Fraud Detection Dataset](https://www.kaggle.com/datasets/kartik2112/fraud-detection), simulated with Sparkov.
- Typeface: Fragment Mono, SIL Open Font License 1.1 (`fonts/LICENSE`).
- Portrait: made with ChatGPT.
