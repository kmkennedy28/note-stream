function sentencesFrom(text) {
    if (typeof Intl.Segmenter === "function") {
        return [...new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(text)]
            .map(item => item.segment.trim())
            .filter(Boolean);
    }
    return (text.match(/[^.!?]+(?:[.!?]+|$)/gu) ?? [])
        .map(sentence => sentence.trim())
        .filter(Boolean);
}

function sentenceKey(sentence) {
    return sentence.normalize("NFKC").toLocaleLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

function uniqueSourceSentences(matches) {
    const seen = new Set();
    const sentences = [];
    for (const match of matches) {
        if (match.match_type === "filename" || typeof match.excerpt !== "string") continue;
        for (const line of match.excerpt.split(/\r?\n/u)) {
            for (const sentence of sentencesFrom(line.replace(/\s+/gu, " "))) {
                const key = sentenceKey(sentence);
                if (!key || seen.has(key)) continue;
                seen.add(key);
                sentences.push(sentence);
            }
        }
    }
    return sentences;
}

function highlightedRuns(text, query) {
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const matcher = new RegExp(escaped, "giu");
    const runs = [];
    let cursor = 0;
    for (const match of text.matchAll(matcher)) {
        if (match.index > cursor) runs.push({ text: text.slice(cursor, match.index), highlighted: false });
        runs.push({ text: match[0], highlighted: true });
        cursor = match.index + match[0].length;
    }
    if (cursor < text.length) runs.push({ text: text.slice(cursor), highlighted: false });
    return runs;
}

function safeFilename(query) {
    const name = [...query.replace(/[<>:"/\\|?*]/gu, "_")]
        .map(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? "_" : character)
        .join("")
        .trim()
        .slice(0, 100);
    return `${name || "keyword-summary"}.pdf`;
}

export async function downloadKeywordSummary(query, matches) {
    const sentences = uniqueSourceSentences(matches);
    if (!sentences.length) throw new Error("No source text was returned for this search.");

    const { jsPDF } = await import("jspdf");
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 48;
    const lineHeight = 16;
    const maxWidth = pageWidth - margin * 2;
    let x = margin;
    let y = margin;

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(18);
    pdf.setTextColor(0, 0, 0);
    for (const line of pdf.splitTextToSize(query, maxWidth)) {
        if (y + 24 > pageHeight - margin) {
            pdf.addPage();
            y = margin;
        }
        pdf.text(line, margin, y);
        y += 24;
    }

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    const nextLine = () => {
        x = margin;
        y += lineHeight;
        if (y > pageHeight - margin) {
            pdf.addPage();
            y = margin;
        }
    };

    for (const sentence of sentences) {
        nextLine();
        for (const run of highlightedRuns(sentence, query)) {
            const tokens = run.text.match(/\S+\s*|\s+/gu) ?? [];
            for (const token of tokens) {
                if (/^\s+$/u.test(token)) {
                    if (x > margin && x + pdf.getTextWidth(token) <= pageWidth - margin) {
                        x += pdf.getTextWidth(token);
                    } else if (x > margin) {
                        nextLine();
                    }
                    continue;
                }

                const word = token.trimEnd();
                const trailingSpace = token.slice(word.length);
                const wordWidth = pdf.getTextWidth(word);
                if (x > margin && x + wordWidth > pageWidth - margin) nextLine();

                pdf.setTextColor(...(run.highlighted ? [0, 102, 204] : [0, 0, 0]));
                if (wordWidth <= maxWidth) {
                    pdf.text(word, x, y);
                    x += wordWidth;
                } else {
                    for (const character of word) {
                        const charWidth = pdf.getTextWidth(character);
                        if (x > margin && x + charWidth > pageWidth - margin) nextLine();
                        pdf.text(character, x, y);
                        x += charWidth;
                    }
                }
                if (trailingSpace && x > margin && x + pdf.getTextWidth(trailingSpace) <= pageWidth - margin) {
                    x += pdf.getTextWidth(trailingSpace);
                } else if (trailingSpace && x > margin) {
                    nextLine();
                }
            }
        }
    }

    pdf.save(safeFilename(query));
}
