"""
Builds hsk_wordlist_chinese.csv: the HSK 3.0 words of levels 1-6.

Sources (download them first):
  hsk30.csv      https://raw.githubusercontent.com/ivankra/hsk30/master/hsk30.csv
                 the official HSK 3.0 list: words, levels and the intended pinyin
  complete.json  https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/complete.json
                 English meanings (CC-CEDICT) and corpus frequency

Usage: python3 tools/build_hsk_wordlist.py hsk30.csv complete.json > hsk_wordlist_chinese.csv

Words are ordered by HSK level, then by frequency within the level, since the
trainer assumes items are ordered by difficulty. Stored progress refers to
words by their row position, so once the list is in use, add new words at the
end rather than rebuilding it in a different order.
"""

import csv
import json
import re
import sys

MAX_LEVEL = 6
MAX_PROMPT_CHARS = 60
SKIP_MEANING = re.compile(
    r"^(surname |(\(\w+\) )?(old |archaic |unofficial |Japanese |erhua )?variant of |see |also pr\. |CL:|abbr\. for )")


def numeric_from_cedict(ref):
    # "愛好|爱好[ai4 hao4]" -> "ai4 hao4"
    match = re.search(r"\[(.*)\]", ref)
    return match.group(1) if match else ""


def key(numeric):
    return numeric.replace("u:", "ü").replace("v", "ü").replace(" ", "")


def clean_meanings(meanings):
    """Drops surnames, variants and cross-references, and keeps the first
    meanings up to MAX_PROMPT_CHARS (always at least one)."""
    kept = [m for m in dict.fromkeys(meanings) if not SKIP_MEANING.match(m)] or meanings
    prompt = kept[0]
    for meaning in kept[1:]:
        if len(prompt) + 2 + len(meaning) > MAX_PROMPT_CHARS:
            break
        prompt += "; " + meaning
    return prompt


def simplify_entry(simplified, pinyin):
    """Official entries such as 称1, 们（朋友们） or 有（一）些 name the word
    together with an example or a homograph number; returns the word itself."""
    simplified = re.sub(r"\d+$", "", simplified.replace("…", ""))
    pinyin = pinyin.replace("…", "")
    if re.search(r"（[^）]*）$", simplified):       # 们（朋友们）: an affix and an example
        simplified = re.sub(r"（[^）]*）$", "", simplified)
        pinyin = re.sub(r"\s*\(.*\)$", "", pinyin)
    else:                                          # 有（一）些: an optional part, left out
        simplified = re.sub(r"（[^）]*）", "", simplified)
        pinyin = re.sub(r"\([^)]*\)", "", pinyin)
    return simplified, pinyin.strip()


def main(hsk_path, dict_path):
    entries = json.load(open(dict_path, encoding="utf-8"))
    # (simplified, numeric key) -> [meanings, frequency]. Lower-case readings
    # come first: capitalized ones are names (还 Huán is a surname).
    forms = {}
    by_word = {}
    for entry in entries:
        frequency = entry.get("frequency", 10 ** 6)
        for form in sorted(entry["forms"], key=lambda f: f["transcriptions"]["numeric"][:1].isupper()):
            numeric = form["transcriptions"]["numeric"]
            for table, k in ((forms, (entry["simplified"], key(numeric).lower())), (by_word, entry["simplified"])):
                found = table.setdefault(k, [[], frequency])
                found[0] += form["meanings"]
                found[1] = min(found[1], frequency)

    words = []
    seen = set()
    for row in csv.DictReader(open(hsk_path, encoding="utf-8")):
        if not row["Level"].isdigit() or int(row["Level"]) > MAX_LEVEL:
            continue
        # "爸爸|爸": the first form is the main one.
        simplified, pinyin = simplify_entry(row["Simplified"].split("|")[0], row["Pinyin"].split("|")[0])
        traditional, _ = simplify_entry(row["Traditional"].split("|")[0], "")
        numeric = numeric_from_cedict(row["CEDICT"])
        if (simplified, numeric) in seen:      # 面1 and 面2
            continue
        seen.add((simplified, numeric))

        found = forms.get((simplified, key(numeric).lower())) or by_word.get(simplified)
        if not found:
            print(f"no meaning for {simplified} {pinyin}, skipped", file=sys.stderr)
            continue
        meanings, frequency = found
        words.append({
            "level": int(row["Level"]),
            "frequency": frequency,
            "hanzi": simplified,
            "traditional": traditional if traditional != simplified else "",
            "pinyin": pinyin,
            "word_en": clean_meanings(meanings),
            "tag": ",".join(p for p in row["POS"].split("/") if p),
            "hsk": row["Level"],
        })

    words.sort(key=lambda w: (w["level"], w["frequency"]))
    columns = ["rank", "hanzi", "traditional", "pinyin", "word_en", "tag", "hsk"]
    out = csv.DictWriter(sys.stdout, fieldnames=columns, extrasaction="ignore", lineterminator="\n")
    out.writeheader()
    for rank, word in enumerate(words, start=1):
        out.writerow({**word, "rank": rank})


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
