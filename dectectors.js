const DETECTION_RULES = [
  {
    id: "secrets",
    label: "API Key / Token",
    patterns: [
      /\bAKIA[0-9A-Z]{16}\b/g,
      /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
      /\bsk[-_](?:live|test|proj)?[-_]?[A-Za-z0-9_-]{16,}\b/g,
      /\bAIza[0-9A-Za-z\-_]{30,}\b/g,
      /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g
    ]
  },
  {
    id: "secrets",
    label: ".env Secret Value",
    groupIndex: 1,
    patterns: [
      /\b(?:API_KEY|SECRET|SECRET_KEY|ACCESS_TOKEN|AUTH_TOKEN|PASSWORD|PASSWD|DB_PASS|PRIVATE_KEY)\s*[=:]\s*["']?([^\s"']{4,})["']?/gi
    ]
  },
  {
    id: "email",
    label: "Email",
    patterns: [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g]
  },
  {
    id: "phone",
    label: "Phone",
    patterns: [/(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}\b/g]
  },
  {
    id: "ip",
    label: "IPv4",
    patterns: [/\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g]
  },
  {
    id: "pan",
    label: "PAN",
    patterns: [/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g]
  },
  {
    id: "aadhaar",
    label: "12-Digit ID",
    patterns: [/\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}\b/g]
  },
  {
    id: "card",
    label: "Card Number",
    patterns: [/\b(?:\d{4}[\s-]?){3}\d{4}\b/g]
  }
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildCustomRule(customInput) {
  if (!customInput || !customInput.trim()) return null;

  const tokens = customInput
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const patterns = [];
  for (const token of tokens) {
    // Support /regex/ syntax if wrapped in slashes
    if (token.startsWith("/") && token.endsWith("/") && token.length > 2) {
      try {
        patterns.push(new RegExp(token.slice(1, -1), "gi"));
      } catch {
        // Ignore incomplete regex while user is still typing
      }
    } else {
      patterns.push(new RegExp(escapeRegex(token), "gi"));
    }
  }

  return patterns.length
    ? { id: "custom", label: "Custom", patterns }
    : null;
}

function extractRedactionBoxes(blocks, activeRuleIds, customInput = "", scale = 1) {
  if (!blocks || !blocks.length) return [];

  const lines = blocks.flatMap((block) =>
    (block.paragraphs || []).flatMap((p) => p.lines || [])
  );

  const activeRules = DETECTION_RULES.filter((r) => activeRuleIds.includes(r.id));
  const customRule = buildCustomRule(customInput);
  if (customRule) activeRules.push(customRule);

  const detections = [];
  const PAD = 4;

  for (const line of lines) {
    const words = (line.words || []).filter((w) => w.text && w.text.trim().length > 0);
    if (!words.length) continue;

    let lineText = "";
    const wordSpans = [];
    for (let i = 0; i < words.length; i++) {
      if (i > 0) lineText += " ";
      const start = lineText.length;
      const clean = words[i].text.trim();
      lineText += clean;
      wordSpans.push({
        start,
        end: lineText.length,
        text: clean,
        bbox: words[i].bbox
      });
    }

    for (const rule of activeRules) {
      for (const baseRegex of rule.patterns) {
        const regex = new RegExp(baseRegex.source, baseRegex.flags);
        let match;

        while ((match = regex.exec(lineText)) !== null) {
          if (match[0].length === 0) {
            regex.lastIndex++;
            continue;
          }

          let matchedText = match[0];
          let mStart = match.index;

          if (rule.groupIndex && match[rule.groupIndex]) {
            const sub = match[rule.groupIndex];
            const offsetInFull = match[0].lastIndexOf(sub);
            mStart = match.index + offsetInFull;
            matchedText = sub;
          }
          const mEnd = mStart + matchedText.length;

          const hitWords = wordSpans.filter(
            (ws) => ws.end > mStart && ws.start < mEnd
          );
          if (!hitWords.length) continue;

          let x0 = Math.min(...hitWords.map((w) => w.bbox.x0));
          let y0 = Math.min(...hitWords.map((w) => w.bbox.y0));
          let x1 = Math.max(...hitWords.map((w) => w.bbox.x1));
          let y1 = Math.max(...hitWords.map((w) => w.bbox.y1));

          if (hitWords.length === 1) {
            const w = hitWords[0];
            const len = w.text.length || 1;
            const relStart = Math.max(0, mStart - w.start) / len;
            const relEnd = Math.min(len, mEnd - w.start) / len;
            const width = w.bbox.x1 - w.bbox.x0;
            x0 = w.bbox.x0 + width * relStart;
            x1 = w.bbox.x0 + width * relEnd;
          }

          // Map upscaled OCR coordinates back to original image pixels
          const box = {
            x: Math.max(0, Math.floor(x0 / scale - PAD)),
            y: Math.max(0, Math.floor(y0 / scale - PAD)),
            w: Math.ceil((x1 - x0) / scale + PAD * 2),
            h: Math.ceil((y1 - y0) / scale + PAD * 2)
          };

          if (!isDuplicateBox(detections, box)) {
            detections.push({
              id: crypto.randomUUID(),
              source: "auto",
              ruleId: rule.id,
              label: rule.label,
              preview: maskPreview(matchedText),
              enabled: true,
              box
            });
          }
        }
      }
    }
  }

  return detections;
}

function isDuplicateBox(existing, candidate) {
  return existing.some((item) => {
    const b = item.box;
    return (
      Math.abs(b.x - candidate.x) < 10 &&
      Math.abs(b.y - candidate.y) < 10 &&
      Math.abs(b.w - candidate.w) < 15 &&
      Math.abs(b.h - candidate.h) < 15
    );
  });
}

function maskPreview(str) {
  if (str.length <= 4) return "••••";
  return `${str.slice(0, 2)}${"•".repeat(Math.min(8, str.length - 4))}${str.slice(-2)}`;
}