const $ = (id) => document.getElementById(id);
const names = { cf: "Cloudflare", groq: "Groq", gemini: "Gemini" };
const models = {
  cf: ["@cf/openai/gpt-oss-20b", "@cf/openai/gpt-oss-120b"],
  groq: ["llama-3.1-8b-instant", "llama-3.3-70b-versatile"],
  gemini: ["gemini-2.5-flash-lite", "gemini-2.5-flash"],
};
const db = await new Promise((resolve, reject) => {
  const r = indexedDB.open("talkmate", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("app");
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
const s = (await new Promise((resolve) => {
  const r = db.transaction("app").objectStore("app").get(1);
  r.onsuccess = () => resolve(r.result);
})) || {
  friends: [],
  chat: "cf",
  check: "cf",
  order: Object.keys(names),
  enabled: {},
  custom: {},
  events: [],
  until: {},
  active: {},
  url: "",
};
function save() {
  const tx = db.transaction("app", "readwrite");
  tx.onabort = () =>
    notify("保存できません。端末の空き容量を確認してください。");
  tx.objectStore("app").put(s, 1);
}
let friend,
  secret = "",
  connected = [],
  timer;
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
async function waiting(button, label, work) {
  const old = button.textContent;
  button.disabled = true;
  button.classList.add("spinning");
  button.setAttribute("aria-busy", "true");
  button.textContent = label;
  try {
    return await work();
  } finally {
    button.textContent = old;
    button.classList.remove("spinning");
    button.removeAttribute("aria-busy");
    button.disabled = false;
  }
}
const translating = new Set();
const listening = new Set();
function progress() {
  const label = translating.has(friend)
    ? "英訳中"
    : listening.has(friend)
      ? "音声入力中"
      : busy.has(friend)
        ? "返信・添削を処理中"
        : "";
  const state = $("state");
  state.classList.toggle("spinning", !!label);
  state.textContent = label;
  $("translate").disabled = translating.has(friend);
  $("send").disabled = !!label;
}
function explanation(m) {
  const clean = (t) => t.replace(/[*#`]/g, "").trim();
  const line = (title, t) =>
    `<article><small>${esc(title)}</small>${esc(clean(t))}</article>`;
  if (m.fullTranslation) {
    const pairs =
      m.pairs?.length > 1
        ? "<details><summary>英文と和訳を見比べる</summary>" +
          m.pairs.map(([en, ja]) => line(en, ja)).join("") +
          "</details>"
        : "";
    return (
      line("全文の意味", m.detail) +
      (m.point ? line("ポイント", m.point) : "") +
      pairs
    );
  }
  if (
    m.point &&
    (m.fullTranslation || m.detail.length <= 70) &&
    m.point.length <= 65
  )
    return line("意味", m.detail) + line("ポイント", m.point);
  const text = clean([m.detail, m.point].filter(Boolean).join(" "));
  const first = text.match(/^.{1,85}?[。！？]/u)?.[0] || text.slice(0, 85);
  if (text.length <= 100) return line("解説", text);
  return (
    line("解説", first + (first.length === 85 ? "…" : "")) +
    `<details><summary>全文を見る</summary><p>${esc(text)}</p></details>`
  );
}
function notify(msg, click, grade = "") {
  clearTimeout(timer);
  const t = $("toast");
  t.dataset.grade = grade;
  t.textContent = msg;
  t.hidden = false;
  t.onclick = () => {
    t.hidden = true;
    click?.();
  };
  timer = setTimeout(() => (t.hidden = true), 6500);
}
function sheet(title, html) {
  $("heading").textContent = title;
  $("panel").innerHTML = html;
  $("panel").scrollTop = 0;
  $("overlay").classList.add("open");
}
const close = () => $("overlay").classList.remove("open");
$("closeBtn").onclick = close;
$("overlay").onclick = (e) => {
  if (e.target === $("overlay")) close();
};
function resize() {
  const v = visualViewport,
    m = document.querySelector("main");
  m.style.height = v.height + "px";
  m.style.top = v.offsetTop + "px";
  $("log").scrollTop = $("log").scrollHeight;
}
visualViewport.onresize = visualViewport.onscroll = resize;
resize();
const themes = [
  "フリートーク",
  "旅行",
  "カフェで注文",
  "仕事",
  "趣味",
  "映画",
  "日常生活",
  "面接",
];
const options = (items, value, label = (x) => x) =>
  items
    .map(
      (x) =>
        `<option value="${esc(x)}" ${x === value ? "selected" : ""}>${esc(label(x))}</option>`,
    )
    .join("");
let friendsTab = false;
const time = (t) =>
  new Date(t).toLocaleTimeString("ja", { hour: "2-digit", minute: "2-digit" });
function open(f) {
  friend = f;
  $("home-screen").classList.toggle("active", !f);
  $("chat-screen").classList.toggle("active", !!f);
  if (f) {
    $("title").textContent = f.name;
    $("draft").value = f.draft || "";
    grow();
    render(f);
  } else list();
}
function bindSwipe(button, f) {
  const row = document.createElement("div");
  row.className = "talk-swipe";
  button.replaceWith(row);
  row.innerHTML =
    '<div class="talk-swipe-actions"><button class="talk-act talk-act-del">削除</button></div>';
  const remove = row.querySelector("button");
  remove.setAttribute("aria-label", f.name + "とのトークを削除");
  row.append(button);
  button.classList.add("talk-swipe-front");
  let start,
    dragged = false,
    offset = 0;
  function move(x) {
    offset = Math.max(-76, Math.min(0, x));
    button.style.transform = `translateX(${offset}px)`;
  }
  function end() {
    start = null;
    button.classList.remove("dragging");
    move(offset < -36 ? -76 : 0);
  }
  button.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    document.querySelectorAll(".talk-swipe-front").forEach((b) => {
      if (b !== button) b.closeRow();
    });
    start = { x: e.clientX, y: e.clientY, offset };
    dragged = false;
    button.setPointerCapture(e.pointerId);
  };
  button.closeRow = () => move(0);
  button.onpointermove = (e) => {
    if (!start || !e.isPrimary) return;
    const dx = e.clientX - start.x;
    if (!dragged && Math.abs(dx) < 9) return;
    if (!dragged && Math.abs(e.clientY - start.y) > Math.abs(dx)) {
      start = null;
      return;
    }
    dragged = true;
    button.classList.add("dragging");
    move(start.offset + dx);
  };
  button.onpointerup = button.onpointercancel = end;
  button.onclick = (e) => {
    if (dragged && e.detail) {
      dragged = false;
      return;
    }
    if (offset) move(0);
    else open(f);
  };
  remove.onfocus = () => move(-76);
  remove.onclick = () => {
    move(0);
    if (busy.has(f) || translating.has(f))
      return notify("処理が終わってから削除してください");
    sheet(
      "トークを削除",
      `<p>${esc(f.name)}とのメッセージ・添削・下書きを削除します。元に戻せません。友だちと英訳帳は残ります。</p><button id="deleteTalk">トークを削除</button><button id="cancelDelete">キャンセル</button>`,
    );
    $("cancelDelete").onclick = close;
    $("deleteTalk").onclick = () => {
      f.log = [];
      f.draft = "";
      delete f.hints;
      f.removed = true;
      save();
      close();
      list();
    };
  };
}
function list() {
  $("nav-talks-tab").classList.toggle("is-on", !friendsTab);
  $("nav-friends-tab").classList.toggle("is-on", friendsTab);
  const q = $("search").value.trim().toLowerCase();
  const rows = s.friends.filter(
    (f) =>
      (friendsTab || !f.removed) &&
      (!q ||
        f.name.toLowerCase().includes(q) ||
        f.log.some((m) => m.text.toLowerCase().includes(q))),
  );
  if (!friendsTab)
    rows.sort((a, b) => (b.log.at(-1)?.at || 0) - (a.log.at(-1)?.at || 0));
  $("home").innerHTML =
    (friendsTab
      ? `<div class="section-header">友だち (${rows.length}人)</div>`
      : s.hideTip || q
        ? ""
        : `<div class="news-ad" id="tip">
<div class="news-ad-body"><div class="news-ad-title">週末の予定を英語で話そう<br>“Any plans for the weekend?”</div><div class="news-ad-meta"><i class="news-ad-info">i</i>今日のひとこと</div></div>
      <div class="news-ad-thumb-wrap">
        <svg class="news-ad-thumb" viewBox="0 0 108 80" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="poi-ad-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#6eb6ff"/>
              <stop offset="0.55" stop-color="#f0b27a"/>
              <stop offset="1" stop-color="#e07a5f"/>
            </linearGradient>
          </defs>
          <rect width="108" height="80" fill="url(#poi-ad-grad)"/>
          <circle cx="80" cy="22" r="12" fill="#ffe08a"/>
          <path d="M0 50 C22 42 38 58 56 48 C74 38 90 52 108 44 V80 H0 Z" fill="#3d6b4f"/>
          <path d="M0 62 C26 54 48 70 70 58 C86 50 98 62 108 56 V80 H0 Z" fill="#2c4f3a"/>
        </svg>
        <button type="button" class="news-ad-hide"  aria-label="非表示">
          <svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4.2 4.2l7.6 7.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        </button>
      </div>

</div>`) +
    (rows
      .map((f) => {
        const m = f.log.findLast((x) => !delayed.has(x));
        return `<button class="list-item friend"><span class="item-avatar">${esc(f.icon)}</span><div class="item-info"><div class="item-name-row"><div class="item-name"><span class="item-name-text">${esc(f.name)}</span></div><span class="item-time">${m && !friendsTab ? time(m.at) : ""}</span></div><div class="item-preview-row"><div class="item-sub">${esc(friendsTab ? preferences(f).personality || preferences(f).relationship : m?.text || f.theme)}</div></div></div></button>`;
      })
      .join("") ||
      `<div class="empty-state"><div class="empty-title">${q ? "検索結果がありません" : friendsTab ? "友だちがいません" : "トークを始めよう！"}</div>${friendsTab || q ? "" : '<div class="empty-desc">以下のボタンからトークを開始できます。</div>'}<button class="action-button" id="first">${friendsTab ? "友だちを追加" : "トークルームを作成"}</button></div>`);
  document.querySelectorAll(".friend").forEach((b, i) => {
    const f = rows[i];
    showAvatar(b.querySelector(".item-avatar"), f.photo, f.icon);
    if (friendsTab) b.onclick = () => open(f);
    else bindSwipe(b, f);
  });
  if ($("first")) $("first").onclick = create;
  if ($("tip"))
    document.querySelector(".news-ad-hide").onclick = () => {
      s.hideTip = true;
      save();
      list();
    };
}
$("search").oninput = list;
$("talks").onclick = $("nav-talks-tab").onclick = () => {
  friendsTab = false;
  list();
};
$("nav-friends-tab").onclick = () => {
  friendsTab = true;
  list();
};
document
  .querySelectorAll(".calendar-date")
  .forEach((el) => (el.textContent = new Date().getDate()));
$("calendar").onclick =
  $("dates").onclick =
  $("find").onclick =
    (e) => {
      const byDate = e.currentTarget.id !== "find";
      sheet(
        byDate ? "日付で探す" : "トーク内検索",
        '<input id="query" type="' +
          (byDate ? "date" : "search") +
          '"><div id="matches"></div>',
      );
      const q = $("query");
      if (byDate)
        q.valueAsDate = new Date(
          Date.now() - new Date().getTimezoneOffset() * 60000,
        );
      q.oninput = () => {
        const found = (friend ? [friend] : s.friends).flatMap((f) =>
          f.log
            .filter((m) =>
              byDate
                ? date(m.at) === date(q.value + "T12:00")
                : m.text.toLowerCase().includes(q.value.toLowerCase()),
            )
            .map((m) => ({ f, m })),
        );
        $("matches").innerHTML =
          found
            .map(
              ({ f, m }) =>
                `<article><small>${esc(f.name)}　${time(m.at)}</small>${esc(m.text)}</article>`,
            )
            .join("") || "メッセージがありません";
        Array.from($("matches").children).forEach(
          (el, i) =>
            (el.onclick = () => {
              const { f, m } = found[i];
              close();
              open(f);
              $("log")
                .querySelectorAll(".msg")
                [f.log.indexOf(m)]?.scrollIntoView({ block: "center" });
            }),
        );
      };
      q.oninput();
    };
$("aiBtn").onclick = $("menu").onclick = settings;
const japanese = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
function recentTurns(log) {
  return log
    .filter((x) => x.me || !japanese.test(x.text))
    .slice(-6)
    .map((x) => [x.me ? "user" : "friend", x.text.slice(0, 480)]);
}

async function showHints() {
  const f = friend;
  if (busy.has(f)) return notify("返信が届いてからヒントを開いてください");
  const context = JSON.stringify({
    friend: f.name,
    ...preferences(f),
    topic: f.theme,
    recent: recentTurns(f.log),
  });
  const last = f.log.at(-1);
  sheet(
    "会話のヒント",
    '<p id="loadingHints" class="spinning" role="status">会話に合うひとことを考えています…</p>',
  );
  const loading = $("loadingHints");
  try {
    if (f.hints?.context !== context) {
      const { ideas } = await ai("hint", context);
      if (last !== f.log.at(-1)) return;
      f.hints = { context, ideas };
      save();
    }
    if (
      !loading.isConnected ||
      friend !== f ||
      !$("overlay").classList.contains("open")
    )
      return;
    sheet(
      "会話のヒント",
      "<p>タップすると入力欄に入ります。送信前に編集できます。</p>" +
        f.hints.ideas
          .map(
            (x) =>
              `<button class="idea" style="text-align:left"><small>${esc(x.ja)}</small>${esc(x.en)}</button>`,
          )
          .join(""),
    );
    document.querySelectorAll(".idea").forEach(
      (btn, i) =>
        (btn.onclick = () => {
          const text = f.hints.ideas[i].en;
          if (
            draft.value.trim() &&
            !confirm("入力中の下書きをこの英文に置き換えますか？")
          )
            return;
          draft.value = text;
          draft.oninput();
          close();
          draft.focus();
        }),
    );
  } catch (error) {
    if (loading.isConnected) {
      loading.classList.remove("spinning");
      loading.textContent = error.message;
    }
  }
}
$("plus-btn").onclick = showHints;
$("themeBtn").onclick = () => {
  sheet(
    "トーク",
    `会話テーマ<select id="theme">${options(themes, friend.theme)}</select><button id="english">日本語を英訳</button><button id="review">添削履歴</button><button id="profile">友だちのプロフィール</button><button id="config">AI設定</button>`,
  );
  $("theme").onchange = () => {
    friend.theme = $("theme").value;
    save();
    close();
  };
  $("english").onclick = () => {
    close();
    $("translate").click();
  };
  $("review").onclick = () => $("historyBtn").click();
  $("profile").onclick = () => profile(friend);
  $("config").onclick = settings;
};
$("emoji-icon").onclick = () => {
  sheet(
    "絵文字",
    '<div id="emojis">' +
      Array.from("🙂😂😍😎🤔🥳😭😅👍👏🙏✨🔥🎉💚")
        .map((x) => "<button>" + x + "</button>")
        .join("") +
      "</div>",
  );
  $("emojis").onclick = (e) => {
    if (e.target.tagName === "BUTTON") {
      draft.value += e.target.textContent;
      draft.oninput();
      close();
      draft.focus();
    }
  };
};
$("back").onclick = () => open(null);
$("add").onclick = create;
function create() {
  profile();
}
$("title").onclick = () => profile(friend);
function showAvatar(el, photo, icon) {
  el.textContent = photo ? "" : icon;
  el.style.backgroundImage = photo ? `url("${photo}")` : "";
}
async function thumbnail(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth,
      h = img.naturalHeight,
      size = Math.min(w, h);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#37414d";
    ctx.fillRect(0, 0, 256, 256);
    ctx.drawImage(
      img,
      (w - size) / 2,
      (h - size) / 2,
      size,
      size,
      0,
      0,
      256,
      256,
    );
    return canvas.toDataURL("image/jpeg", 0.87);
  } finally {
    URL.revokeObjectURL(url);
  }
}
const genders = ["男性", "女性", "ノンバイナリー", "指定しない"];
const advancedKeys = [
  "myGender",
  "relation",
  "interests",
  "level",
  "initiative",
];
const groups = {
  gender: ["相手の性別", genders, false, "相手の性別や代名詞"],
  myGender: [
    "相手から見たあなたの性別",
    genders,
    false,
    "あなたの性別や代名詞",
  ],
  persona: [
    "性格",
    [
      "明るい",
      "優しい",
      "クール",
      "人見知り",
      "冗談好き",
      "好奇心旺盛",
      "甘えん坊",
      "落ち着いている",
      "聞き上手",
      "マイペース",
    ],
    true,
    "性格や趣味を自由に入力",
  ],
  relation: [
    "相手から見たあなたとの関係",
    [
      "友だち",
      "親友",
      "幼なじみ",
      "同級生",
      "同僚",
      "恋人",
      "気になる相手",
      "知り合ったばかり",
    ],
    false,
    "例　留学先のルームメイト",
  ],
  interests: [
    "共通の趣味",
    [
      "映画",
      "ドラマ",
      "音楽",
      "ゲーム",
      "旅行",
      "料理",
      "スポーツ",
      "読書",
      "アニメ",
      "写真",
      "カフェ巡り",
      "ファッション",
    ],
    true,
    "ほかの趣味を読点や改行で区切って追加",
  ],
  level: [
    "英語の難しさ",
    ["やさしい英語", "日常英会話", "ネイティブ同士"],
    false,
    "例　難しい単語は控えめに",
  ],
  initiative: [
    "話題の振り方",
    ["聞き役", "お互いに話す", "相手から積極的に"],
    false,
    "例　質問は控えめに",
  ],
  amount: [
    "返信の長さ",
    ["ひとこと", "短め", "ふつう", "長め"],
    false,
    "例　英語で20語くらい",
  ],
  tone: [
    "口調",
    [
      "フランク",
      "丁寧",
      "そっけない",
      "やわらかい",
      "スラング多め",
      "略語多め",
      "小文字中心",
    ],
    true,
    "話し方やメッセージの癖",
  ],
  emoji: [
    "絵文字",
    ["なし", "たまに", "多め"],
    false,
    "使ってほしい絵文字など",
  ],
};
const lengths = {
  ひとこと: "1–5 words",
  短め: "one short sentence",
  ふつう: "1–2 sentences",
  長め: "3–5 conversational sentences",
};
function preferences(f, log = f.log) {
  const combine = (k) =>
    [...(f.picks?.[k] || []), f[k]].filter(Boolean).join("、") || undefined;
  return {
    friendGender: combine("gender"),
    userGender: combine("myGender"),
    userNickname: f.nickname || undefined,
    avoidTopics: f.avoid || undefined,
    englishLevel: combine("level"),
    conversationStyle: combine("initiative"),
    optionalSharedHobby: sharedHobby(f, log),
    personality: combine("persona"),
    relationship:
      combine("relation") === "気になる相手"
        ? "friend_has_crush_on_user"
        : combine("relation"),
    speakingStyle: combine("tone"),
    emojiFrequency: combine("emoji"),
    replyLength: lengths[combine("amount")] || combine("amount"),
  };
}
function sharedHobby(f, log) {
  const hobbies = [
    ...(f.picks?.interests || []),
    ...(f.interests || "").split(/[、,，\n]/),
  ]
    .map((x) => x.trim())
    .filter(Boolean);
  if (!hobbies.length) return;
  const turns = log.filter((m) => m.me).length;
  if (turns % 8 !== 3) return;
  return hobbies[Math.floor(turns / 8) % hobbies.length];
}
function choiceFields(f, advanced = false) {
  return Object.entries(groups)
    .filter(([key]) => advancedKeys.includes(key) === advanced)
    .map(([key, [title, choices, multi, example]]) => {
      const active = f.picks?.[key] || [];
      const custom = !!f[key];
      return `<div class="choices" data-key="${key}"><b>${title}</b>${multi ? "<span>複数選択可</span>" : ""}<div>${[...choices, "カスタム"].map((label) => `<button aria-pressed="${label === "カスタム" ? custom : active.includes(label)}">${label}</button>`).join("")}</div><textarea id="${key}" rows="2" maxlength="${key === "persona" ? 240 : 120}" placeholder="${example}" ${custom ? "" : "hidden"}>${esc(f[key])}</textarea></div>`;
    })
    .join("");
}
function bindChoices() {
  document.querySelectorAll(".choices").forEach((group) => {
    const key = group.dataset.key;
    group.onclick = (e) => {
      const btn = e.target;
      if (btn.tagName !== "BUTTON") return;
      const on = btn.getAttribute("aria-pressed") === "false";
      if (!groups[key][2])
        group
          .querySelectorAll("button")
          .forEach((b) => b.setAttribute("aria-pressed", "false"));
      btn.setAttribute("aria-pressed", String(on));
      const field = $(key);
      field.hidden =
        group
          .querySelector("button:last-child")
          .getAttribute("aria-pressed") !== "true";
      if (!field.hidden && btn.textContent === "カスタム") field.focus();
    };
  });
}
function saveChoices() {
  const values = { picks: {} };
  document.querySelectorAll(".choices").forEach((group) => {
    const key = group.dataset.key;
    values.picks[key] = Array.from(
      group.querySelectorAll("button[aria-pressed=true]:not(:last-child)"),
      (b) => b.textContent,
    );
    values[key] = $(key).hidden
      ? ""
      : $(key)
          .value.trim()
          .replace(/\s*\n+\s*/g, key === "interests" ? "、" : " ");
  });
  return values;
}
function localNames(profile) {
  const info = Object.values(profile).join(" ");
  const names =
    profile.friendGender === "女性"
      ? ["Mia", "Aria", "Ruby", "Luna", "Nina", "Ivy", "Ella", "Zoe"]
      : profile.friendGender === "男性"
        ? ["Kai", "Noah", "Finn", "Theo", "Leo", "Owen", "Max", "Eli"]
        : ["Alex", "Sam", "Riley", "Sky", "Charlie", "Taylor", "Avery", "Ash"];
  const tag = /ゲーム|ゲーマー|gaming|オタク/i.test(info)
    ? "gg"
    : /音楽|バンド|music/i.test(info)
      ? "fm"
      : /写真|カメラ/.test(info)
        ? "jpg"
        : /人見知り|静か|クール/.test(info)
          ? "moon"
          : /明るい|冗談好き|フランク/.test(info)
            ? "hey"
            : "";
  const i = Math.floor(Math.random() * names.length);
  return [0, 1, 2].map((n) => {
    const name = names[(i + n) % names.length];
    if (!tag || /丁寧|同僚/.test(info)) return name;
    return [
      name.toLowerCase() + "." + tag,
      tag + "_" + name.toLowerCase(),
      name,
    ][n];
  });
}
function bindNames() {
  const btn = $("suggestNames"),
    area = $("nameOptions"),
    name = $("name");
  btn.onclick = async () => {
    const choices = saveChoices();
    const profile = preferences({ ...choices, log: [] });
    const input = {
      gender: profile.friendGender,
      traits: profile.personality,
      style: profile.speakingStyle,
      emoji: profile.emojiFrequency,
      hobbies: [...(choices.picks.interests || []), choices.interests].filter(
        Boolean,
      ),
      avoid: [
        name.value,
        ...Array.from(area.querySelectorAll("button"), (b) => b.textContent),
      ],
    };
    let names,
      local = true;
    if (secret && s.enabled[s.check] && connected.includes(s.check)) {
      try {
        names = (
          await waiting(btn, "名前を考え中", () =>
            ai("names", JSON.stringify(input)),
          )
        ).names;
        local = false;
      } catch {
        notify("AIの候補を取得できず、端末内で提案しました");
      }
    }
    if (!btn.isConnected) return;
    names ??= localNames({ ...profile, hobbies: input.hobbies });
    area.innerHTML =
      "<small>" +
      (local ? "端末内の候補" : "AIの候補") +
      "をタップして入力</small>";
    for (const proposed of names) {
      const b = document.createElement("button");
      b.textContent = proposed.trim();
      b.onclick = () => {
        name.value = b.textContent;
        area.replaceChildren();
      };
      area.append(b);
    }
  };
}
function profile(existing) {
  const f = existing || { theme: themes[0], log: [], icon: "🐱" };
  let photo = f.photo;
  sheet(
    existing ? "友だちのプロフィール" : "友だちを追加",
    `
 <div class="row"><span id="preview" class="item-avatar"></span>
 <label class="pick">画像を選ぶ<input type="file" id="photo" accept="image/*"></label>
 <button id="clearPhoto">画像を外す</button></div>
 <p>画像は中央を正方形に切り抜き、この端末に保存します。</p>
 <label>画像なしのアイコン<select id="icon">${options(["🐱", "🦊", "🐼", "🐶", "🐰", "🐧"], f.icon)}</select></label>
 <label>名前<input id="name" maxlength="30" value="${esc(f.name)}" placeholder="Alex"></label>
 <button id="suggestNames">キャラ設定から名前を提案</button><div id="nameOptions"></div>
 ${choiceFields(f)}
 <details id="advanced"><summary>高度な設定</summary>
 <p>この友だちだけに適用します。共通の趣味は話の流れに合うときだけ使います。</p>
 <label>あなたの呼び名<input id="nickname" maxlength="32" placeholder="例　Yu" value="${esc(f.nickname)}"></label>
 ${choiceFields(f, true)}
 <label>避けたい話題<input id="avoid" maxlength="100" placeholder="例　仕事の話、恋愛相談" value="${esc(f.avoid)}"></label>
 </details>
 <button class="primary" id="make">${existing ? "保存" : "作成してトーク"}</button>`,
  );
  bindChoices();
  bindNames();
  const make = $("make"),
    picker = $("photo");
  const preview = () => {
    showAvatar($("preview"), photo, $("icon").value);
    $("clearPhoto").hidden = !photo;
  };
  preview();
  $("icon").onchange = preview;
  $("clearPhoto").onclick = () => {
    photo = null;
    preview();
  };
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.disabled = make.disabled = $("clearPhoto").disabled = true;
    try {
      photo = await waiting(make, "画像を処理中", () => thumbnail(file));
      if (make.isConnected) preview();
    } catch {
      notify("画像を読み込めません。JPEGまたはPNGをお試しください。");
    } finally {
      picker.value = "";
      if (make.isConnected)
        picker.disabled = make.disabled = $("clearPhoto").disabled = false;
    }
  };
  make.onclick = () => {
    const name = $("name").value.trim();
    if (!name) return notify("名前を入力してください");
    Object.assign(f, {
      name,
      photo,
      icon: $("icon").value,
      nickname: $("nickname").value.trim(),
      avoid: $("avoid").value.trim(),
      ...saveChoices(),
    });
    if (!existing) s.friends.unshift(f);
    save();
    close();
    open(f);
  };
}
const busy = new Set();
const delayed = new WeakSet();
function render(f) {
  if (!friend) return open(null);
  if (friend !== f) return;
  progress();
  $("log").innerHTML = f.log
    .map((m, i) => {
      if (delayed.has(m)) return "";
      const divider = !i || date(f.log[i - 1].at) !== date(m.at);
      return (
        (divider
          ? `<div class="date-divider-msg">${date(m.at) === date(Date.now()) ? "今日" : date(m.at)}</div>`
          : "") +
        `<div class="msg msg-group ${m.me ? "me" : m.continuation ? "partner grouped" : "partner"}">${m.me ? "" : '<span class="avatar">' + esc(f.icon) + "</span>"}<div class="msg-content"><button class="msg-bubble">${esc(m.text)}</button></div><div class="msg-meta">${m.replied ? "既読<br>" : ""}${time(m.at)}</div></div>`
      );
    })
    .join("");
  $("log")
    .querySelectorAll(".avatar")
    .forEach((el) => {
      showAvatar(el, f.photo, f.icon);
      el.onclick = () => profile(f);
    });
  $("log")
    .querySelectorAll("button")
    .forEach((b, i) => (b.onclick = () => detail(f, f.log[i])));
  $("log").scrollTop = $("log").scrollHeight;
}
function detail(f, m) {
  sheet(
    "メッセージ",
    `<article>${esc(m.text)}</article>${m.fixed ? "<small>" + (grades[m.grade] || "添削") + "</small>" + esc(m.fixed) + "<p>" + esc(m.note) + "</p>" : ""}${m.detail ? explanation(m) + '<button id="why">全文を訳し直す</button>' : '<button id="why">意味とポイントを見る</button>'}${m.me && (!m.note || !m.replied) ? '<button id="retry">未取得の結果を再試行</button>' : ""}`,
  );
  if ($("retry"))
    $("retry").onclick = () => {
      close();
      run(f, m);
    };
  if ($("why"))
    $("why").onclick = async (e) => {
      const b = e.target;

      try {
        const result = await waiting(b, "解説を作成中", () =>
          ai(
            "explain",
            JSON.stringify({
              previous: f.log[f.log.indexOf(m) - 1]?.text.slice(-240),
              input: m.text,
              redo: !!m.detail,
            }),
          ),
        );
        m.detail = result.detail;
        m.fullTranslation = true;
        m.pairs = Array.isArray(result.pairs) ? result.pairs : [];
        m.point = typeof result.point === "string" ? result.point : "";
        save();
        if (b.isConnected) detail(f, m);
      } catch (err) {
        notify(err.message);
        b.disabled = false;
      }
    };
}
$("historyBtn").onclick = () =>
  sheet(
    "添削履歴",
    friend.log
      .filter((m) => m.note)
      .reverse()
      .map(
        (m) =>
          `<article>${esc(m.text)}<small>→ ${esc(m.fixed)}</small>${esc(m.note)}</article>`,
      )
      .join("") || "まだ添削はありません",
  );
const errors = {
  incomplete: "訳に抜けがあります。再試行してください",
  conflict: "プロフィールと矛盾する返信を除外しました。再試行してください",
  language: "英語の返信を取得できませんでした。もう一度お試しください",
  login: "Workerの合言葉を確認してください",
  auth: "APIの認証に失敗しました。WorkerのSecretsを確認してください",
  binding: "CloudflareのWorkers AIへのアクセス権限を確認してください",
  missing: "WorkerにAPIキーがありません",
  slow: "短時間のアクセス制限です。1分後に再試行してください",
  network: "通信エラー。Worker URL・CORS・回線を確認してください",
  model: "モデル名またはリクエストが無効です",
  quota: "APIの利用上限です",
  format: "AIの回答形式が不正です",
  input: "入力内容を確認してください",
};
async function post(body) {
  if (!s.url || !secret)
    throw Error("右上のメニュー／AI設定でWorker URLと合言葉を入力してください");
  try {
    const r = await fetch(s.url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + secret,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      redirect: "error",
    });
    return await r.json();
  } catch {
    return { error: "network" };
  }
}
const model = (role, p) =>
  s.custom[role + p] || models[p][Number(role === "check")];
const pending = new Map();
function ai(task, input, testing) {
  const key = JSON.stringify([task, input, testing, s.native, s.chat, s.check]);
  if (!pending.has(key))
    pending.set(
      key,
      request(task, input, testing).finally(() => pending.delete(key)),
    );
  return pending.get(key);
}
function hasJapanese(task, result) {
  if (task === "chat" || task === "both")
    return [result?.reply, result?.reaction, result?.afterthought].some(
      (x) => typeof x === "string" && japanese.test(x),
    );
  if (task === "hint" && Array.isArray(result?.ideas))
    return result.ideas.some((x) => japanese.test(x?.en));
  return task === "translate" && japanese.test(result?.english);
}
function deniesCrush(text) {
  const normalized = text.toLowerCase().replaceAll("’", "'");
  return /\b(?:no crush(?:es)?|i (?:don't|do not) (?:have (?:a|any) crush(?:es)?|like (?:anyone|anybody))|i'm not (?:into|interested in) (?:anyone|anybody)|no one (?:i like|special))(?=\s*(?:$|[.,!;]|right now|at all|on (?:you|anyone|anybody)\b))/i.test(
    normalized,
  );
}
function problem(payload, data) {
  if (data.error) return data.error;
  if (hasJapanese(payload.task, data.result)) return "language";
  if (
    ["chat", "both"].includes(payload.task) &&
    JSON.parse(payload.input).relationship === "friend_has_crush_on_user" &&
    deniesCrush(data.result?.reply || "")
  )
    return "conflict";
}
async function request(task, input, testing) {
  const role =
    testing || (task === "chat" || task === "both" ? "chat" : "check");
  const native = s.native !== false;
  const base = s[role];
  if (!s.enabled[base])
    throw Error(
      "設定のAPI接続管理で" + names[base] + "への送信を許可してください",
    );
  const list = [
    base,
    ...(!testing && s.auto ? s.order.filter((p) => p !== base) : []),
  ];
  for (const p of list) {
    if (!s.enabled[p] || !connected.includes(p)) continue;
    if (!testing && s.auto && s.until[p] > Date.now()) continue;
    const payload = { task, p, input, native, model: model(role, p) };
    let data = await post(payload);
    const issue = problem(payload, data);
    if (["language", "conflict", "incomplete"].includes(issue)) {
      s.events.push({
        at: Date.now(),
        task,
        p,
        tokens: data.tokens,
        error: issue,
      });
      save();
      if (!s.enabled[p]) throw Error("送信許可が解除されました");
      data = await post({ ...payload, englishRetry: issue !== "incomplete" });
    }
    data.error = problem(payload, data);
    const event = {
      at: Date.now(),
      task,
      p,
      tokens: data.tokens,
      remaining: data.remaining,
      error: data.error,
    };
    s.events.push(event);
    save();
    if (data.error === "quota") {
      const t = data.retry;
      s.until[p] = t
        ? isFinite(t)
          ? Date.now() + Number(t) * 1000
          : Date.parse(t)
        : null;
      save();
      if (!testing && s.auto) continue;
    }
    if (data.error) throw Error(names[p] + " ・ " + errors[data.error]);
    const result = data.result;
    const fields = {
      chat: ["reply"],
      check: ["fixed", "note"],
      both: ["reply", "fixed", "note"],
      translate: ["english"],
      explain: ["detail"],
      names: [],
      hint: [],
      test: [],
    }[task];
    if (
      !result ||
      (task === "names" &&
        (!Array.isArray(result.names) ||
          result.names.length !== 3 ||
          new Set(result.names).size !== 3 ||
          result.names.some(
            (x) => typeof x !== "string" || !x.trim() || x.length > 30,
          ))) ||
      (task === "hint" &&
        (!Array.isArray(result.ideas) ||
          result.ideas.length !== 3 ||
          result.ideas.some(
            (x) =>
              !["ja", "en"].every(
                (k) =>
                  typeof x?.[k] === "string" &&
                  x[k].trim() &&
                  x[k].length <= 300,
              ),
          ))) ||
      fields.some((k) => typeof result[k] !== "string" || !result[k].trim()) ||
      (testing && result.ok !== true)
    ) {
      event.error = "format";
      save();
      throw Error(errors.format);
    }
    if (!testing) {
      if ((s.active[role] || base) !== p) showSwitch(p);
      s.active[role] = p;
    }
    delete s.until[p];
    save();
    return result;
  }
  throw Error(
    !connected.includes(base)
      ? "設定からWorkerに接続し、APIキーを確認してください"
      : "利用上限です。設定で他のAPIを確認してください",
  );
}
const grades = { ok: "✓ 自然", close: "△ 惜しい", error: "✕ 要修正" };
function gradeFor(r, text) {
  if (r.grade === "error" || r.grade === "close") return r.grade;
  const normalize = (x) => x.toLowerCase().replace(/[\s.!?,。！？”“]/g, "");
  if (normalize(text) !== normalize(r.fixed)) return "close";
  return "ok";
}
const words = (text) => text.trim().split(/\s+/).length;
function chatParts(result, allow, limit) {
  let reply = result.reply.trim();
  // Keep complete sentences together. Never cut a sentence in half.
  if (words(reply) > limit) {
    const sentences = reply.split(/(?<=[.!?])\s+/);
    let short = "";
    for (const sentence of sentences) {
      const next = (short + " " + sentence).trim();
      if (words(next) > limit) break;
      short = next;
    }
    if (short && !short.endsWith("?")) reply = short;
  }
  const lines = reply
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const single = [lines.join(" ")];
  if (!allow || words(reply) > Math.min(limit, 24)) return single;
  // Split only a reaction followed by an independent, relevant question.
  const parts =
    lines.length === 1
      ? reply.match(/^(.{2,55}?[.!…]+)\s+([^.!?]+\?)$/u)?.slice(1)
      : lines;
  if (
    !parts ||
    !/\b(?:sucks|rough|sorry|awful|hurt|unfair|tough|no way|wow|congrats|congratulations|amazing|incredible|that['’]s huge|oh no|happy for you|frustrating|that stings|that sounds)\b/i.test(
      parts[0],
    )
  )
    return single;
  if (
    !/[?][^a-z]*$/i.test(parts[1]) ||
    /^(?:and|but|so|or|because)\b/i.test(parts[1])
  )
    return single;
  if (
    parts.length === 3 &&
    !/^(?:call me|let['’]s|i can|i['’]ll|we should|tell me)\b/i.test(parts[2])
  )
    return single;
  if (
    parts.length > 3 ||
    words(parts[0]) > 9 ||
    parts.some((x) => words(x) > 14) ||
    new Set(parts.map((x) => x.toLowerCase().replace(/[.!?\s]/g, ""))).size !==
      parts.length
  )
    return single;
  return parts;
}
async function run(f, m) {
  if (busy.has(f)) return notify("処理中です");
  busy.add(f);
  render(f);
  const prior = f.log.slice(0, f.log.indexOf(m));
  const recent = recentTurns(
    preferences(f, prior).relationship === "friend_has_crush_on_user"
      ? prior.filter((x) => x.me || !deniesCrush(x.text))
      : prior,
  );
  const summary = prior
    .slice(0, -6)
    .filter((x) => x.me)
    .slice(-5)
    .map((x) => x.text.split(/[.!?]/)[0].slice(0, 65));
  const wordBudget =
    { ひとこと: 5, 短め: 12, ふつう: 22, 長め: 45 }[f.picks?.amount?.[0]] ??
    (f.amount ? 80 : 18);
  const allowBurst =
    wordBudget > 5 &&
    !prior
      .filter((x) => x.me)
      .slice(-1)
      .some((x) => x.burst) &&
    !/\?\s*$|^(?:(?:hi|hey|hello|yo)(?:[, ]+\w+)?|ok|yes|no|same|thanks|lol|nice|cool|sure|yeah|yep|nope|absolutely|exactly|totally|me too|same here)\W*$/i.test(
      m.text.trim(),
    );
  const context = JSON.stringify({
    friend: f.name,
    ...preferences(f, prior),
    allowBurst,
    wordBudget,
    topic: m.theme,
    summary,
    recent,
    input: m.text,
  });
  async function get(task, input) {
    const r = await ai(task, input);
    const queue = [];
    if (task !== "check") {
      const parts = chatParts(r, allowBurst, wordBudget);
      m.burst = parts.length > 1;
      const messages = parts.map((text, i) => ({
        text,
        at: Date.now(),
        continuation: i > 0,
      }));
      if (f.log.at(-1) === m && friend === f) {
        for (const next of messages.slice(1)) {
          delayed.add(next);
          queue.push(next);
        }
      }
      f.log.splice(f.log.indexOf(m) + 1, 0, ...messages);
      m.replied = true;
    }
    if (task !== "chat") {
      m.fixed = r.fixed;
      m.note = r.note;
      m.grade = gradeFor(r, m.text);
      const spacing = (t) => t.replace(/,\s*/g, ", ").trim();
      if (
        r.fixed !== m.text &&
        spacing(r.fixed).toLowerCase() === spacing(m.text).toLowerCase()
      ) {
        m.grade = "ok";
        m.fixed = spacing(m.text);
        m.note = "自然な表現です。";
      }
      if (friend === f)
        notify(
          grades[m.grade] + "　" + m.fixed + "\n" + m.note,
          () => detail(f, m),
          m.grade,
        );
    }
    save();
    render(f);
    for (const next of queue) {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(1550, 680 + next.text.length * 17)),
      );
      delayed.delete(next);
      next.at = Date.now();
      save();
      render(f);
    }
  }
  const jobs =
    s.eco && !m.note && !m.replied
      ? [get("both", context)]
      : [
          !m.replied && get("chat", context),
          !m.note &&
            get(
              "check",
              JSON.stringify({
                topic: m.theme,
                recent: recent.slice(-4),
                input: m.text,
              }),
            ),
        ];
  const failed = (await Promise.allSettled(jobs)).find(
    (x) => x.status === "rejected",
  );
  busy.delete(f);
  render(f);
  if (failed) notify(failed.reason.message + "（吹き出しから再試行）");
}
const draft = $("draft");
function updateSend() {
  const active = !!draft.value || document.activeElement === draft;
  $("send").classList.toggle("active-blue", active);
  $("send-mic-svg").innerHTML = active ? SEND_SVG : MIC_SVG;
}
const MIC_SVG =
  '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>';
const SEND_SVG = '<path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>';
draft.onfocus = draft.onblur = updateSend;
function grow() {
  updateSend();
  draft.style.height = "auto";
  draft.style.height = Math.min(110, draft.scrollHeight) + "px";
}
draft.oninput = () => {
  grow();
  friend.draft = draft.value;
  save();
};
$("send").onclick = () => {
  const f = friend,
    text = draft.value.trim();
  if (!text) {
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Speech) return notify("キーボードの音声入力をご利用ください");
    const mic = new Speech();
    mic.lang = "en-US";
    mic.onresult = (e) => {
      if (friend === f) {
        draft.value = e.results[0][0].transcript;
        draft.oninput();
      }
    };
    mic.onerror = () =>
      notify("音声入力が使えません。マイクの権限を確認してください");
    listening.add(f);
    progress();
    mic.onend = () => {
      listening.delete(f);
      progress();
    };
    try {
      mic.start();
    } catch {
      mic.onend();
      notify("音声入力を開始できませんでした");
    }
    return;
  }
  if (!secret) return settings();
  if (busy.has(f)) return notify("前の返信を待ってください");
  if (/[ぁ-んァ-ン一-龥]/.test(text)) return $("translate").click();
  const m = { text, at: Date.now(), me: true, theme: f.theme };
  delete f.removed;
  f.log.push(m);
  draft.value = "";
  draft.oninput();
  run(f, m);
};
$("translate").onclick = async () => {
  const f = friend,
    text = draft.value.trim();
  if (!text) return notify("日本語を入力してください");
  if (!secret) return settings();
  try {
    f.translations ??= [];
    let en = f.translations.find((x) => x[0] === text)?.[1];
    if (!en) {
      translating.add(f);
      progress();
      try {
        en = (await ai("translate", text)).english;
      } finally {
        translating.delete(f);
        progress();
      }
      f.translations.push([text, en]);
      save();
    }
    if (friend === f && draft.value.trim() === text) {
      draft.value = en;
      draft.oninput();
      notify("英訳を確認して送信してください");
    }
  } catch (err) {
    notify(err.message);
  }
};
const setup = {
  cf: "Workers AI は Worker の AI バインディングで接続します。必要な Secret は APP_SECRET のみです。",
  groq: '<a href="https://console.groq.com/keys">Groq APIキー取得</a> で作成し GROQ_KEY に登録。',
  gemini:
    '<a href="https://aistudio.google.com/apikey">Gemini APIキー取得</a> で作成し GEMINI_KEY に登録。',
};
const roles = { chat: "会話", check: "添削" };
const tasks = {
  ...roles,
  both: "会話＋添削",
  translate: "英訳",
  explain: "解説",
  names: "名前の提案",
  hint: "会話のヒント",
  test: "テスト",
};
const date = (t) => new Date(t).toLocaleDateString();
function settings() {
  const today = s.events.filter((x) => date(x.at) === date(Date.now()));
  const count = (k) =>
    today.filter((x) => !x.error && (x.task === k || x.task === "both")).length;
  const measured = today.filter((x) => typeof x.tokens === "number");
  sheet(
    "設定",
    `<h3>Worker 接続</h3>
<p>初回は <a href="https://github.com/unconditioalLOVE/test/blob/main/README.md">設置手順</a> に従ってWorkerを公開し、Secretsに APP_SECRET（Groq・Geminiを使う場合は各APIキーも）を登録してください。信頼できる自分のURLだけを指定してください。</p>
<input id="url" type="url" placeholder="https://….workers.dev" value="${esc(s.url)}"><input id="pass" type="password" autocomplete="off" placeholder="APP_SECRET（再読込で消去）"><button id="connect">接続状態を確認</button>
<h3>API接続管理</h3><p>許可したサービスには会話・人格・入力文が送信されます。自動切り替え時には別の会社にも送信されます。</p>
${s.order.map((p) => `<article><label><input type="checkbox" id="${p}" ${s.enabled[p] ? "checked" : ""}> ${names[p]} に送信を許可</label><small>${!secret ? "未接続" : connected.includes(p) ? "設定済み・テスト可能" : "未設定"}</small><details><summary>設定方法</summary>${setup[p]}</details></article>`).join("")}
<h3>AI設定</h3>
${Object.keys(roles)
  .map(
    (k) =>
      `<b>${roles[k]}用AI</b><select id="${k}">${options(Object.keys(names), s[k], (p) => names[p])}</select><input list="${k}list" id="${k}model" value="${esc(model(k, s[k]))}"><datalist id="${k}list">${options(models[s[k]])}</datalist><div class="row"><button id="${k}test">接続テスト</button><small>現在 ${names[s.active[k] || s[k]]}</small></div>`,
  )
  .join("")}
<p>モデルは手入力可。英訳・解説は添削用AIを使用。</p>
<label><input type="checkbox" id="native" ${s.native !== false ? "checked" : ""}> ネイティブモード</label>
<p>文法に加え、直前の会話に合う自然な言い方も添削します。オフにすると文法中心になります。会話のヒントは「＋」から添削用AIにリクエストできます。</p>
<label><input type="checkbox" id="eco" ${s.eco ? "checked" : ""}> 節約モード（会話用AIで添削も実行）</label>
<label><input type="checkbox" id="auto" ${s.auto ? "checked" : ""}> 上限時に自動切り替え</label>
<p>選択したAIを優先し、上限時は次の順に試します。制限解除後は次の送信で自動復帰します。</p>
${s.order.map((p, i) => `<div class="row"><strong>${i + 1}. ${names[p]}</strong>${i ? '<button id="up' + p + '">↑ 優先</button>' : ""}</div>`).join("")}
<button id="reset">制限の記録を消して選択したAPIに戻す</button>
<h3>本日の利用状況（この端末）</h3>
<div>API試行 ${today.length} 回 ／ 会話 ${count("chat")} 回 ／ 添削 ${count("check")} 回</div>
<p>トークン ${measured.length ? measured.reduce((n, x) => n + x.tokens, 0) + "（取得分のみ）" : "不明"}<br>残り回数は最新のAPI応答による推定。制限期間は各社で異なります。</p>
${s.order
  .map((p) => {
    const all = s.events.filter((x) => x.p === p),
      last = all.at(-1);
    return `<details><summary>${names[p]}　${today.filter((x) => x.p === p).length} 回 ／ 残り ${esc(last?.remaining ?? "不明")}${s.until[p] > Date.now() ? "<br>再開予定 " + new Date(s.until[p]).toLocaleString() : ""}</summary>${all
      .slice(-50)
      .reverse()
      .map(
        (x) =>
          "<p>" +
          new Date(x.at).toLocaleString() +
          " " +
          tasks[x.task] +
          " " +
          (errors[x.error] || "成功") +
          "</p>",
      )
      .join("")}</details>`;
  })
  .join("")}`,
  );
  $("panel")
    .querySelectorAll("a")
    .forEach((a) => {
      a.target = "_blank";
      a.rel = "noopener";
    });
  function refresh() {
    const y = $("panel").scrollTop;
    save();
    settings();
    $("panel").scrollTop = y;
  }
  $("connect").onclick = async () => {
    try {
      const url = new URL($("url").value);
      if (url.protocol !== "https:" || url.username || url.password)
        throw Error();
      const changed = s.url !== url.origin;
      s.url = url.origin;
      secret = $("pass").value.trim() || (changed ? "" : secret);
      connected = [];
      const res = await waiting($("connect"), "接続を確認中", () =>
        post({ task: "status" }),
      );
      if (!Array.isArray(res)) {
        secret = "";
        notify(errors[res.error] || "接続失敗");
      } else {
        connected = res;
        notify("接続しました。利用サービスを許可してください");
      }
      refresh();
      if (friend) render(friend);
    } catch {
      notify("HTTPSのWorker URLと合言葉を入力してください");
    }
  };
  for (const p of s.order) {
    $(p).onchange = () => {
      s.enabled[p] = $(p).checked;
      save();
    };
    if ($("up" + p))
      $("up" + p).onclick = () => {
        const i = s.order.indexOf(p);
        s.order.splice(i, 1);
        s.order.splice(i - 1, 0, p);
        refresh();
      };
  }
  for (const k in roles) {
    $(k).onchange = () => {
      s[k] = $(k).value;
      delete s.active[k];
      refresh();
    };
    $(k + "model").onchange = () => {
      s.custom[k + s[k]] = $(k + "model").value.trim();
      save();
    };
    $(k + "test").onclick = async () => {
      try {
        await waiting($(k + "test"), "テスト中", () => ai("test", "ping", k));
        notify("接続成功");
      } catch (e) {
        notify(e.message);
      }
      refresh();
    };
  }
  for (const k of ["auto", "eco", "native"])
    $(k).onchange = () => {
      s[k] = $(k).checked;
      save();
    };
  $("reset").onclick = () => {
    s.until = {};
    s.active = {};
    refresh();
  };
}
$("gear").onclick = settings;
open(null);

let switchTimer;
function showSwitch(p) {
  const el = $("switchNotice");
  el.hidden = false;
  el.textContent = names[p] + " に切り替えました";
  clearTimeout(switchTimer);
  switchTimer = setTimeout(() => (el.hidden = true), 4000);
}

const tabs = document.querySelectorAll(".tab-item");
tabs[0].onclick = () =>
  sheet(
    "ホーム",
    `<article>友だち　${s.friends.length}人</article><button id="allFriends">友だち一覧</button><button id="newFriend">友だちを追加</button><button id="preferences">AI設定・利用状況</button>`,
  );
$("panel").addEventListener("click", (e) => {
  if (e.target.id === "allFriends") {
    close();
    $("nav-friends-tab").click();
  }
  if (e.target.id === "newFriend") create();
  if (e.target.id === "preferences") settings();
});
tabs[1].onclick = () => {
  $("search").value = "";
  $("talks").click();
  $("home").scrollTop = 0;
};
tabs[2].onclick = () =>
  sheet(
    "英訳帳",
    s.friends
      .flatMap((f) =>
        (f.translations || [])
          .slice()
          .reverse()
          .map(
            ([ja, en]) =>
              `<article><small>${esc(f.name)}</small>${esc(en)}<p>${esc(ja)}</p></article>`,
          ),
      )
      .join("") || "日本語を英訳するとここに保存されます。",
  );
tabs[3].onclick = () =>
  sheet(
    "添削履歴",
    s.friends
      .flatMap((f) =>
        f.log
          .filter((m) => m.note)
          .reverse()
          .map(
            (m) =>
              `<article><small>${esc(f.name)}　${date(m.at)}</small>${esc(m.text)}<small>→ ${esc(m.fixed)}</small><p>${esc(m.note)}</p></article>`,
          ),
      )
      .join("") || "まだ添削はありません",
  );
tabs[4].onclick = settings;
