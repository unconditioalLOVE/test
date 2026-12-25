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
function notify(msg, click) {
  clearTimeout(timer);
  const t = $("toast");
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
function open(f) {
  friend = f;
  $("back").hidden = $("room").hidden = !f;
  $("home").hidden = $("add").hidden = !!f;
  $("title").textContent = f ? f.icon + " " + f.name : "Talkmate";
  if (f) {
    $("theme").innerHTML = options(themes, f.theme);
    $("draft").value = f.draft || "";
    grow();
    render(f);
  } else {
    $("home").innerHTML =
      "<h3>トーク　" +
      s.friends.length +
      "</h3>" +
      s.friends
        .map(
          (x) =>
            `<button class="row friend"><span class="avatar">${x.icon}</span><div class="grow"><b>${esc(x.name)}</b><p>${esc(x.log.at(-1)?.text || x.theme)}</p></div></button>`,
        )
        .join("") +
      (s.friends.length
        ? ""
        : '<div class="hero"><i>Hi!</i><h2>英語で、ちょっとおしゃべり。</h2><p>名前と性格を決めて、AIの友達を作ろう。<br>英文の添削はトークの上に届きます。</p><button class="primary" id="first">＋ 友達を作る</button></div>');
    document
      .querySelectorAll(".friend")
      .forEach((b, i) => (b.onclick = () => open(s.friends[i])));
    if ($("first")) $("first").onclick = create;
  }
}
$("theme").onchange = () => {
  friend.theme = $("theme").value;
  save();
};
$("back").onclick = () => open(null);
$("add").onclick = create;
function create() {
  sheet(
    "友達を追加",
    `アイコン<select id="icon">${options(["🐱", "🦊", "🐼", "🐶", "🐰", "🐧"])}</select>名前<input id="name" maxlength="30" placeholder="Alex">性格・関係・口調<textarea id="persona" maxlength="240" placeholder="明るい同級生。映画好きで、話し方はカジュアル。"></textarea><button class="primary" id="make">作成してトーク</button>`,
  );
  $("make").onclick = () => {
    const name = $("name").value.trim();
    if (!name) return notify("名前を入力してください");
    const f = {
      name,
      icon: $("icon").value,
      persona: $("persona").value.trim().replace(/\s+/g, " "),
      theme: themes[0],
      log: [],
    };
    s.friends.unshift(f);
    save();
    close();
    open(f);
  };
}
const busy = new Set();
function render(f) {
  if (!friend) return open(null);
  if (friend !== f) return;
  $("state").textContent = busy.has(f)
    ? "処理中…"
    : !secret
      ? "⚙ 設定でWorkerに接続してください"
      : "吹き出しをタップして文法・語彙を確認";
  $("log").innerHTML = f.log
    .map(
      (m) =>
        `<div class="msg ${m.me ? "me" : ""}"><button>${esc(m.text)}</button><time>${new Date(m.at).toLocaleTimeString("ja", { hour: "2-digit", minute: "2-digit" })}${m.note ? " ✓" : ""}</time></div>`,
    )
    .join("");
  $("log")
    .querySelectorAll("button")
    .forEach((b, i) => (b.onclick = () => detail(f, f.log[i])));
  $("log").scrollTop = $("log").scrollHeight;
}
function detail(f, m) {
  sheet(
    "メッセージ",
    `<article>${esc(m.text)}</article>${m.fixed ? "<small>添削</small>" + esc(m.fixed) + "<p>" + esc(m.note) + "</p>" : ""}${m.detail ? esc(m.detail) : '<button id="why">意味・文法・語彙を解説</button>'}${m.me && (!m.note || !m.replied) ? '<button id="retry">未取得の結果を再試行</button>' : ""}`,
  );
  if ($("retry"))
    $("retry").onclick = () => {
      close();
      run(f, m);
    };
  if ($("why"))
    $("why").onclick = async (e) => {
      const b = e.target;
      b.disabled = true;
      try {
        m.detail = (await ai("explain", m.text)).detail;
        save();
        if (b.isConnected) b.replaceWith(m.detail);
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
  login: "Workerの合言葉を確認してください",
  auth: "APIの認証に失敗しました。WorkerのSecretsを確認してください",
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
    throw Error("⚙ 設定でWorker URLと合言葉を入力してください");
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
  const key = JSON.stringify([task, input, testing, s.chat, s.check]);
  if (!pending.has(key))
    pending.set(
      key,
      request(task, input, testing).finally(() => pending.delete(key)),
    );
  return pending.get(key);
}
async function request(task, input, testing) {
  const role =
    testing || (task === "chat" || task === "both" ? "chat" : "check");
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
    const data = await post({ task, p, input, model: model(role, p) });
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
      test: [],
    }[task];
    if (
      !result ||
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
async function run(f, m) {
  if (busy.has(f)) return notify("処理中です");
  busy.add(f);
  render(f);
  const prior = f.log.slice(0, f.log.indexOf(m));
  const recent = prior
    .slice(-6)
    .map((x) => [x.me ? "user" : "friend", x.text.slice(0, 480)]);
  const summary = prior
    .slice(0, -6)
    .filter((x) => x.me)
    .slice(-5)
    .map((x) => x.text.split(/[.!?]/)[0].slice(0, 65));
  const context = JSON.stringify({
    friend: f.name,
    personality: f.persona,
    topic: m.theme,
    summary,
    recent,
    input: m.text,
  });
  async function get(task, input) {
    const r = await ai(task, input);
    if (task !== "check") {
      f.log.splice(f.log.indexOf(m) + 1, 0, { text: r.reply, at: Date.now() });
      m.replied = true;
    }
    if (task !== "chat") {
      m.fixed = r.fixed;
      m.note = r.note;
      if (friend === f)
        notify("✓ 添削　" + m.fixed + "\n" + m.note, () => detail(f, m));
    }
    save();
    render(f);
  }
  const jobs =
    s.eco && !m.note && !m.replied
      ? [get("both", context)]
      : [
          !m.replied && get("chat", context),
          !m.note &&
            get(
              "check",
              JSON.stringify({ previous: recent.at(-1), input: m.text }),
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
function grow() {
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
  if (!text) return;
  if (!secret) return settings();
  if (busy.has(f)) return notify("前の返信を待ってください");
  if (/[ぁ-んァ-ン一-龥]/.test(text)) return $("translate").click();
  const m = { text, at: Date.now(), me: true, theme: f.theme };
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
      en = (await ai("translate", text)).english;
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
  cf: '<a href="https://dash.cloudflare.com/">Cloudflare</a> のアカウント概要からAccount IDをコピーして ACCOUNT_ID に登録。マイプロフィール → API トークン → 作成で対象アカウントの Workers AI 読み取り・編集を許可し CF_TOKEN に登録。',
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
<p>初回は <a href="https://github.com/unconditioalLOVE/test/blob/main/README.md">設置手順</a> に従ってWorkerを公開し、Secretsに APP_SECRET と利用するサービスの認証情報を登録してください。信頼できる自分のURLだけを指定してください。</p>
<input id="url" type="url" placeholder="https://….workers.dev" value="${esc(s.url)}"><input id="pass" type="password" autocomplete="off" placeholder="APP_SECRET（再読込で消去）"><button id="connect">接続状態を確認</button>
<h3>API接続管理</h3><p>許可したサービスには会話・人格・入力文が送信されます。自動切り替え時には別の会社にも送信されます。</p>
${s.order.map((p) => `<article><label><input type="checkbox" id="${p}" ${s.enabled[p] ? "checked" : ""}> ${names[p]} に送信を許可</label><small>${!secret ? "未接続" : connected.includes(p) ? "認証情報あり・テスト可能" : "未設定"}</small><details><summary>設定方法</summary>${setup[p]}</details></article>`).join("")}
<h3>AI設定</h3>
${Object.keys(roles)
  .map(
    (k) =>
      `<b>${roles[k]}用AI</b><select id="${k}">${options(Object.keys(names), s[k], (p) => names[p])}</select><input list="${k}list" id="${k}model" value="${esc(model(k, s[k]))}"><datalist id="${k}list">${options(models[s[k]])}</datalist><div class="row"><button id="${k}test">接続テスト</button><small>現在 ${names[s.active[k] || s[k]]}</small></div>`,
  )
  .join("")}
<p>モデルは手入力可。英訳・解説は添削用AIを使用。</p>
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
      const res = await post({ task: "status" });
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
        await ai("test", "ping", k);
        notify("接続成功");
      } catch (e) {
        notify(e.message);
      }
      refresh();
    };
  }
  for (const k of ["auto", "eco"])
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
