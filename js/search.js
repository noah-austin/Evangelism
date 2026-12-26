// Forgiving search for the whole site.
// - Ignores filler words ("why does God allow suffering" searches god, allow, suffering).
// - Matches word endings loosely (suffering = suffer = suffers), word starts while typing,
//   one-letter typos (words of 5+ letters), and common synonyms (gay = homosexuality, LDS = Mormon).
// - Ranks by where the words appear: title, then other phrasings, then summaries, then body.
// - Reads Bible references like "jn 3 16" or "1 cor 15".
(function () {
  "use strict";

  const STOP = new Set(
    ("a an the and or but if then so of to in on at by for from with about into as is are was were be been being am " +
      "do does did doing done have has had i im me my we us our you your he she they them their it its this that these those " +
      "there here what whats why how who whom which when where whos can could would should will shall may might must " +
      "just really very also any some all say says said tell told show explain mean means meaning " +
      "know think thing things get got let lets want anything something someone people person " +
      "verse verses bible says passage " +
      // contractions typed without the apostrophe
      "dont doesnt didnt isnt arent wasnt werent cant couldnt wont wouldnt shouldnt aint ive youre theyre").split(" ")
  );
  // Words that stay even though they look like filler, because they carry meaning in this site.
  const KEEP = new Set(["no", "not", "never", "god", "who", "all", "only", "one", "good", "bad", "evil", "bible", "people", "person"]);

  // Each group is treated as the same idea. Single words only (they are stemmed below).
  const SYN_GROUPS = [
    "suffering suffer pain evil hurt tragedy",
    "hell judgment judge punishment damnation lake wrath",
    "gay homosexual homosexuality lgbt lgbtq lesbian samesex",
    "transgender trans gender",
    "lds mormon mormonism",
    "jw jehovah jehovahs watchtower witness",
    "evolution darwin darwinism evolve",
    "muslim muslims islam quran koran allah muhammad",
    "atheist atheism atheists unbeliever",
    "agnostic agnosticism",
    "contradiction contradict contradictions inconsistent error errors discrepancy",
    "reliable reliability trustworthy accurate accuracy manuscripts manuscript corrupted changed",
    "denomination denominations denominational",
    "catholic catholicism pope",
    "trinity triune",
    "resurrection resurrected risen rose tomb",
    "abortion unborn prolife prochoice fetus",
    "yeshua yahweh",
    "salvation saved save savior",
    "pastor pastors priest priests clergy",
    "middleman mediator middle",
    "unreached heard hear tribe tribes",
    "hypocrite hypocrites hypocrisy",
    "religion religious",
    "baptism baptize baptized baptizing",
    "repent repentance",
    "grace mercy",
    "law commandments commandment",
    "sin sins sinner sinners",
    "heaven paradise",
    "miracle miracles supernatural",
    "creation creator created genesis",
    "science scientific scientist scientists",
    "church churches",
    "prayer pray praying",
    "marriage married divorce",
    "faith belief believe believing trust",
    "works deeds",
    "christian christians christianity",
    "jesus christ messiah",
    "spirit ghost",
    "predestination predestine predestined election elect calvinism calvinist sovereignty",
    "porn pornography lust",
    "die dies died death dead dying afterlife",
    "ot old",
    "nt new",
  ];

  function norm(s) {
    return String(s ?? "")
      .toLowerCase()
      .replace(/\[\[([^\]]+)\]\]/g, "$1")
      .replace(/\{\{([^|}]+)\|[^}]+\}\}/g, "$1")
      .replace(/[’'`]/g, "")
      .replace(/same[\s-]+sex/g, "samesex")
      .replace(/pro[\s-]+(life|choice)/g, "pro$1")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }
  function stem(w) {
    if (w.length <= 3 || /^\d/.test(w)) return w;
    if (w.endsWith("ies") && w.length > 4) w = w.slice(0, -3) + "y";
    else if (w.endsWith("sses")) w = w.slice(0, -2);
    else if (/(ches|shes|xes|zes)$/.test(w)) w = w.slice(0, -2);
    else if (w.endsWith("s") && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
    if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
    else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
    if (w.length > 4 && /([bdfgklmnprt])\1$/.test(w)) w = w.slice(0, -1);
    if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
    return w;
  }
  const words = (s) => norm(s).split(" ").filter(Boolean);
  const toks = (s) => words(s).map(stem);

  const SYN = new Map();
  for (const g of SYN_GROUPS) {
    const list = [...new Set(g.split(" ").map(stem))];
    for (const w of list) SYN.set(w, (SYN.get(w) || []).concat(list.filter((x) => x !== w)));
  }

  // Edit distance of at most 1 (including one swapped pair of letters).
  function near(a, b) {
    if (a === b) return true;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    let i = 0;
    while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) {
      if (a.slice(i + 1) === b.slice(i + 1)) return true;
      return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
    }
    return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }

  const W = [10, 7, 4, 1]; // title, other phrasings, summary lines, body

  // entries: [{ title, alt, key, body, boost, ...anything }]
  function create(entries) {
    const vocab = new Set();
    for (const e of entries) {
      e._f = [e.title, e.alt, e.key, e.body].map((t) => {
        const set = new Set(toks(t));
        set.forEach((x) => vocab.add(x));
        return set;
      });
      e._phrase = " " + norm([e.title, e.alt, e.phrase].join(" | ")) + " ";
    }
    const vlist = [...vocab];

    function expand(term, last) {
      const m = new Map([[term, 1]]);
      for (const s of SYN.get(term) || []) if (!m.has(s)) m.set(s, 0.8);
      if (term.length >= 3 || (last && term.length >= 2)) {
        let n = 0;
        for (const v of vlist) {
          if (v.length > term.length && v.startsWith(term) && !m.has(v)) {
            m.set(v, last ? 0.85 : 0.6);
            if (++n > 60) break;
          }
        }
      }
      // Typo matching only for longer words: short ones ("weed") hit too many real words
      if (term.length >= 5 && !vocab.has(term)) {
        for (const v of vlist) {
          if (!m.has(v) && v[0] === term[0] && near(term, v)) {
            m.set(v, 0.6);
            for (const s of SYN.get(v) || []) if (!m.has(s)) m.set(s, 0.5);
          }
        }
      }
      return m;
    }

    function query(q) {
      const all = words(q);
      let content = all.filter((w) => KEEP.has(w) || !STOP.has(w));
      if (!content.length) content = all;
      const terms = [...new Set(content.map(stem))];
      if (!terms.length) return { results: [], terms: [] };
      const lastRaw = /\s$/.test(q) ? null : stem(all[all.length - 1] || "");
      const exp = terms.map((t) => expand(t, t === lastRaw));
      const need = terms.length <= 2 ? terms.length : Math.ceil(terms.length * 0.6);
      const phrase = " " + content.join(" ") + " ", rawPhrase = " " + all.join(" ") + " ";
      const out = [];
      for (const e of entries) {
        let score = 0, matched = 0, bodyOnly = false;
        for (const m of exp) {
          let best = 0, bestField = -1;
          for (let f = 0; f < 4; f++) {
            if (W[f] <= best) break;
            for (const [tok, qual] of m) {
              if (qual * W[f] > best && e._f[f].has(tok)) {
                best = qual * W[f];
                bestField = f;
              }
            }
          }
          if (best) {
            matched++;
            score += best;
            if (bestField === 3) bodyOnly = true;
          }
        }
        if (matched < need) continue;
        if (matched === terms.length) score += 4;
        if (all.length > 1 && (e._phrase.includes(rawPhrase) || (content.length > 1 && e._phrase.includes(phrase)))) score += 15;
        score += e.boost || 0;
        out.push({ e, score, bodyOnly });
      }
      out.sort((a, b) => b.score - a.score);
      return { results: out, terms: exp };
    }

    // The sentence in a long text that best fits the search, for showing under a result.
    function snippet(text, exp, max = 170) {
      const parts = String(text || "").split(/(?<=[.!?”"])\s+|\n+/).filter((s) => s.trim());
      let best = "", bs = 0;
      for (const p of parts) {
        const set = new Set(toks(p));
        let s = 0;
        for (const m of exp) for (const [tok] of m) if (set.has(tok)) { s++; break; }
        if (s > bs) { bs = s; best = p; }
      }
      best = best.replace(/^[-*\s]+/, "").trim();
      return best.length > max ? best.slice(0, max).replace(/\s+\S*$/, "") + "..." : best;
    }

    return { query, snippet };
  }

  // ── Bible references ("jn 3 16", "1 cor 15:3", "psalm 23") ──
  const ALIAS = {
    gen: "Genesis", ge: "Genesis", gn: "Genesis", ex: "Exodus", exo: "Exodus", exod: "Exodus", lev: "Leviticus", lv: "Leviticus",
    num: "Numbers", nm: "Numbers", deut: "Deuteronomy", dt: "Deuteronomy", deu: "Deuteronomy", josh: "Joshua", jos: "Joshua",
    judg: "Judges", jdg: "Judges", ru: "Ruth", "1sam": "1 Samuel", "2sam": "2 Samuel", "1sm": "1 Samuel", "2sm": "2 Samuel",
    "1kgs": "1 Kings", "2kgs": "2 Kings", "1ki": "1 Kings", "2ki": "2 Kings", "1chr": "1 Chronicles", "2chr": "2 Chronicles",
    neh: "Nehemiah", est: "Esther", ps: "Psalms", psa: "Psalms", psalm: "Psalms", pss: "Psalms", prov: "Proverbs", pr: "Proverbs",
    prv: "Proverbs", eccl: "Ecclesiastes", ecc: "Ecclesiastes", qoh: "Ecclesiastes", song: "Song of Solomon", sos: "Song of Solomon",
    songofsongs: "Song of Solomon", isa: "Isaiah", is: "Isaiah", jer: "Jeremiah", lam: "Lamentations", ezek: "Ezekiel", eze: "Ezekiel",
    ezk: "Ezekiel", dan: "Daniel", dn: "Daniel", hos: "Hosea", joe: "Joel", am: "Amos", obad: "Obadiah", ob: "Obadiah",
    jon: "Jonah", jnh: "Jonah", mic: "Micah", nah: "Nahum", hab: "Habakkuk", zeph: "Zephaniah", zep: "Zephaniah", hag: "Haggai",
    zech: "Zechariah", zec: "Zechariah", mal: "Malachi", mt: "Matthew", matt: "Matthew", mat: "Matthew", mk: "Mark", mrk: "Mark",
    mar: "Mark", lk: "Luke", luk: "Luke", jn: "John", jhn: "John", joh: "John", ac: "Acts", act: "Acts", rom: "Romans", ro: "Romans",
    rm: "Romans", "1cor": "1 Corinthians", "2cor": "2 Corinthians", "1co": "1 Corinthians", "2co": "2 Corinthians", gal: "Galatians",
    ga: "Galatians", eph: "Ephesians", phil: "Philippians", php: "Philippians", col: "Colossians", "1thess": "1 Thessalonians",
    "2thess": "2 Thessalonians", "1th": "1 Thessalonians", "2th": "2 Thessalonians", "1tim": "1 Timothy", "2tim": "2 Timothy",
    "1ti": "1 Timothy", "2ti": "2 Timothy", tit: "Titus", philem: "Philemon", phm: "Philemon", heb: "Hebrews", jas: "James",
    jm: "James", jam: "James", "1pet": "1 Peter", "2pet": "2 Peter", "1pt": "1 Peter", "2pt": "2 Peter", "1pe": "1 Peter",
    "2pe": "2 Peter", "1jn": "1 John", "2jn": "2 John", "3jn": "3 John", "1john": "1 John", "2john": "2 John", "3john": "3 John",
    jud: "Jude", jd: "Jude", rev: "Revelation", re: "Revelation", rv: "Revelation", revelations: "Revelation",
  };
  // books: list of book titles in order. Returns { book, ch, v, v2 } or null.
  function parseRef(q, books) {
    const s = String(q || "").toLowerCase().replace(/\b(first|1st|i)\s+(?=[a-z])/, "1").replace(/\b(second|2nd|ii)\s+(?=[a-z])/, "2")
      .replace(/\b(third|3rd|iii)\s+(?=[a-z])/, "3").trim();
    const m = s.match(/^([123])?\s*([a-z][a-z\s]*?)\.?\s*(\d{1,3})(?:\s*[:.\s]\s*(\d{1,3})(?:\s*-\s*(\d{1,3}))?)?\s*$/);
    if (!m) return null;
    const key = (m[1] || "") + m[2].replace(/\s+/g, "");
    let book = ALIAS[key];
    if (!book) {
      const keyOf = (t) => t.toLowerCase().replace(/\s+/g, "");
      book = books.find((t) => keyOf(t) === key) || (key.replace(/^\d/, "").length >= 3 && books.find((t) => keyOf(t).startsWith(key)));
      if (!book && key.length >= 4) book = books.find((t) => near(key, keyOf(t)) || near(key, keyOf(t).replace(/s$/, "")));
    }
    if (!book) return null;
    return { book, ch: +m[3], v: m[4] ? +m[4] : null, v2: m[5] ? +m[5] : null };
  }
  // Does a stored ref like "1 Corinthians 15:3-4" fall inside the parsed ref?
  function refMatches(ref, p) {
    const m = String(ref).match(/^(.+?)\s+(\d+)(?::(\d+)(?:-(\d+))?)?/);
    if (!m) return false;
    const book = m[1] === "Psalm" ? "Psalms" : m[1];
    if (book !== p.book || +m[2] !== p.ch) return false;
    if (p.v == null || !m[3]) return true;
    const a = +m[3], b = m[4] ? +m[4] : a, qa = p.v, qb = p.v2 || p.v;
    return a <= qb && qa <= b;
  }

  window.SiteSearch = { create, parseRef, refMatches, norm, stem };
})();
