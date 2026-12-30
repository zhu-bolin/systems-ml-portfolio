# Bolin Zhu's portfolio

[Live site](https://zhu-bolin.github.io/systems-ml-portfolio/) · [Résumé](Bolin-Zhu-Resume.pdf)

Click around or press `/` for the terminal. Try `fraud 95 shared`, then `fraud 95 separate`. Watch the second bar.

![My portfolio home screen with the project log open](art/home.png)

## [Fraud coverage](https://zhu-bolin.github.io/systems-ml-portfolio/#/projects/fraud)

I got 95% coverage across all payments. On fraud alone, I got 13.9%. I gave fraud its own cutoff and coverage jumped to 95.0%. When I tried those same cutoffs on the next six months of payments, I got 93.1%.

[Code and results](https://github.com/zhu-bolin/conformal-fraud-detection)

<details>
<summary>Results by cutoff</summary>

| Command | All payments | Fraud | Fraud, next six months | Both labels | Neither label |
| --- | ---: | ---: | ---: | ---: | ---: |
| `fraud 90 shared` | 90.0% | 3.9% | 2.7% | 0.0% | 10.0% |
| `fraud 90 separate` | 90.0% | 90.1% | 87.3% | 0.0% | 9.8% |
| `fraud 95 shared` | 95.0% | 13.9% | 10.0% | 0.0% | 5.0% |
| `fraud 95 separate` | 95.0% | 95.0% | 93.1% | 0.0% | 4.4% |
| `fraud 99 shared` | 99.0% | 42.5% | 36.6% | 0.0% | 1.0% |
| `fraud 99 separate` | 99.0% | 99.1% | 98.6% | 3.8% | 0.0% |

</details>

## [Financial sentiment](https://zhu-bolin.github.io/systems-ml-portfolio/#/projects/sentiment)

I tested four models on the same 339 sentences from financial news. Qwen’s median time was 560 ms. I checked the logs and realized I was timing two calls for 274 of those sentences. Asking for JSON up front cut the median to 254 ms and cost me one correct answer.

[Code and results](https://github.com/zhu-bolin/financial-llm-eval) · [Why Qwen needed a second try](https://zhu-bolin.github.io/systems-ml-portfolio/#/blog/001)

<details>
<summary>All six runs</summary>

| Command | Run | Correct of 339 | Median time |
| --- | --- | ---: | ---: |
| `model fin` | FinBERT, fine-tuned | 324 | 9 ms |
| `model dis` | DistilBERT, fine-tuned | 321 | 6 ms |
| `model gpt` | gpt-5.4-mini | 331 | 700 ms |
| `model one` | Qwen, one-line prompt | 269 | 284 ms |
| `model tun` | Qwen, tuned prompt | 309 | 560 ms |
| `model jsn` | Qwen, tuned prompt, JSON | 308 | 254 ms |

</details>

## Run locally

The site uses plain HTML, CSS and JavaScript. The demos read saved results from `js/results.js`, so you don't need to run the models.

```sh
python3 -m http.server 8000
```

Open [localhost:8000](http://localhost:8000/). With the server running, use `python3 tools/check.py` to test the routes, demos and terminal. The tests need [Playwright](https://playwright.dev/python/) and Google Chrome.

To make an offline copy, run `python3 tools/export.py`. It writes `build/Bolin-Zhu-Systems-ML.html`.

## Credits

Original design and interface adapted from [Kelvin Chang](https://www.kelvinchang.xyz/)'s [portfolio](https://github.com/kelvinchangw/kelvinchang). Personal content, projects and customizations by Bolin Zhu.

- Interface: the map, terminal, opening, cursors and most of the styles started from [revision 463ed28](https://github.com/kelvinchangw/kelvinchang/tree/463ed2828f667afce6da3c55b4d8524ee319a977) of his repository. That code is his and has no open-source license, so ask him before reusing it.
- Sentences: [Financial PhraseBank](https://arxiv.org/abs/1307.5336) (Malo et al.), CC BY-NC-SA 3.0. The site only stores which ones each model got right.
- Payments: [Credit Card Transactions Fraud Detection Dataset](https://www.kaggle.com/datasets/kartik2112/fraud-detection), simulated with Sparkov.
- Typeface: Fragment Mono, SIL Open Font License 1.1 (`fonts/LICENSE`).
- Portrait: made with ChatGPT.
