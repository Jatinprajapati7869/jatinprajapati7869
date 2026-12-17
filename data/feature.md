### <img src="data/tsuzuri/tsuki.png" width="36" alt="Tsuki, the learning companion in a purple coat"> [Tsuzuri](https://tsuzuri.xyz/)

I started Tsuzuri because I could recognize kanji that I couldn’t write from memory. It began as a handwriting app. Now I’m working on a way to learn Japanese from the first sounds through to conversation.

**Available on Android** · Practise over 2,000 kanji from JLPT N5 to N1, hiragana and katakana. Watch the stroke order, write from memory and see how a word fits into a sentence. Core study works offline.

<p align="center">
  <img src="data/tsuzuri/watch.webp" width="19%" alt="Watch the stroke order">
  <img src="data/tsuzuri/write.webp" width="19%" alt="Write from memory">
  <img src="data/tsuzuri/read.webp" width="19%" alt="Read in context">
  <img src="data/tsuzuri/quiz.webp" width="19%" alt="Test your recall">
  <img src="data/tsuzuri/review.webp" width="19%" alt="Review past lessons">
</p>

[Get it on Google Play](https://play.google.com/store/apps/details?id=com.tsuzuri.kanji) · [Study guides](https://tsuzuri.xyz/guides/) · [Printable worksheets](https://tsuzuri.xyz/printables/)

<img align="right" width="112" src="data/tsuzuri/tsumugi-concept.svg" alt="Concept art of Tsumugi, the AI Japanese teacher in development">

**In development · Tsumugi**

I’m building an AI Japanese teacher for a structured beginner course. I want you to be able to interrupt a voice lesson, ask Tsumugi to slow down and try the same phrase together. You’ll still be able to go straight to kanji practice.

<details>
<summary>How I’m building Tsuzuri</summary>

In Flutter, I use vector paths to check each stroke as you write. Drift and SQLite keep progress on the device, and FSRS uses your review history to decide when to bring a character back.

For voice lessons, I’m working on streaming audio so Tsumugi can pause when you speak and pick up where you left off. My goal is for a word you hear in a lesson to turn up later in reading, handwriting and review.

</details>

<details>
<summary>日本語で読む</summary>

読めても、いざ書こうとすると思い出せない漢字がありました。それが Tsuzuri を作ったきっかけです。Android 版では、ひらがな、カタカナ、2,000 字以上の漢字を学べます。筆順を確認し、手書きで練習して、自分に合ったタイミングで復習できます。基本の学習はオフラインでもできます。

現在は、AI 日本語教師の Tsumugi と発音や会話を練習できる入門コースを開発中です。これまでどおり、漢字だけを自分のペースで練習することもできます。

</details>
