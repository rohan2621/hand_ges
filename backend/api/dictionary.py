"""
Verified Local Text-to-ASL Dictionary Engine.
Tokenizes English input, searches sign_dictionary/metadata.json for verified WLASL sign clips,
and falls back explicitly to verified ASL manual alphabet fingerspelling for unsupported words.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from backend.config import DICT_DIR

DISCLAIMER = (
    "Word-level ASL gloss lookup + fingerspelling is a communication aid and NOT full ASL "
    "grammatical translation. ASL uses distinct syntax, spatial grammar, and facial non-manual markers."
)

# Careful lemma aliases ONLY when exact sign gloss exists in the verified dictionary
SAFE_LEMMA_ALIASES = {
    "thanks": "thank you",
    "hi": "hello",
    "hey": "hello",
    "drinks": "drink",
    "drinking": "drink",
    "eats": "eat",
    "eating": "eat",
    "helps": "help",
    "helping": "help",
    "wants": "want",
    "needs": "need",
    "likes": "like",
    "loves": "love",
    "goes": "go",
    "going": "go",
    "comes": "come",
    "coming": "come",
    "friends": "friend",
    "books": "book",
    "computers": "computer",
    "doctors": "doctor",
    "foods": "food",
    "schools": "school",
    "works": "work",
    "working": "work",
    "times": "time",
    "names": "name",
    "families": "family",
    "meets": "meet",
    "meeting": "meet",
}


class SignDictionaryService:
    def __init__(self, dict_dir: Path = DICT_DIR) -> None:
        self.dict_dir = dict_dir
        self.meta_path = dict_dir / "metadata.json"
        self.signs_by_word: dict[str, dict[str, Any]] = {}
        self.alphabet_by_letter: dict[str, dict[str, Any]] = {}
        self.all_signs: list[dict[str, Any]] = []
        self.reload()

    def reload(self) -> None:
        self.signs_by_word.clear()
        self.alphabet_by_letter.clear()
        self.all_signs.clear()

        if not self.meta_path.exists():
            return

        data = json.loads(self.meta_path.read_text(encoding="utf-8"))
        for entry in data.get("signs", []):
            word = entry["word"].strip().lower()
            video_path = self.dict_dir / "videos" / entry["video_file"]
            enriched = {
                **entry,
                "available": video_path.exists(),
                "media_url": f"/dictionary-media/videos/{entry['video_file']}",
            }
            self.signs_by_word[word] = enriched
            self.all_signs.append(enriched)

        for entry in data.get("alphabet", []):
            letter = entry["letter"].strip().upper()
            svg_path = self.dict_dir / "alphabet" / entry["file"]
            self.alphabet_by_letter[letter] = {
                **entry,
                "available": svg_path.exists(),
                "media_url": f"/dictionary-media/alphabet/{entry['file']}",
            }

    def list_signs(self, query: str = "") -> dict[str, Any]:
        q = query.strip().lower()
        items = [
            s for s in self.all_signs
            if not q or q in s["word"].lower() or q in s["gloss"].lower()
        ]
        return {
            "total": len(self.all_signs),
            "filtered": len(items),
            "disclaimer": DISCLAIMER,
            "signs": items,
            "alphabet": [self.alphabet_by_letter[k] for k in sorted(self.alphabet_by_letter)],
        }

    def translate_text(self, text: str) -> dict[str, Any]:
        cleaned = re.sub(r"[^\w\s']", " ", text.lower()).strip()
        raw_words = [w for w in cleaned.split() if w]

        sequence: list[dict[str, Any]] = []
        i = 0
        while i < len(raw_words):
            # Check 2-word multi-word sign phrases first (e.g., "thank you")
            if i + 1 < len(raw_words):
                bigram = f"{raw_words[i]} {raw_words[i + 1]}"
                if bigram in self.signs_by_word and self.signs_by_word[bigram]["available"]:
                    sign = self.signs_by_word[bigram]
                    sequence.append({
                        "token": bigram,
                        "matched_gloss": sign["gloss"],
                        "match_type": "VERIFIED_SIGN",
                        "supported": True,
                        "media_url": sign["media_url"],
                        "source_dataset": sign["source_dataset"],
                        "source_video_id": sign["source_video_id"],
                        "license": sign["license"],
                        "letters": [],
                    })
                    i += 2
                    continue

            token = raw_words[i]
            lookup_key = token if token in self.signs_by_word else SAFE_LEMMA_ALIASES.get(token, token)
            sign = self.signs_by_word.get(lookup_key)
            if sign and sign["available"]:
                sequence.append({
                    "token": token,
                    "matched_gloss": sign["gloss"],
                    "match_type": "VERIFIED_SIGN",
                    "supported": True,
                    "media_url": sign["media_url"],
                    "source_dataset": sign["source_dataset"],
                    "source_video_id": sign["source_video_id"],
                    "license": sign["license"],
                    "letters": [],
                })
            else:
                alpha_letters = []
                for ch in token.upper():
                    if ch in self.alphabet_by_letter and self.alphabet_by_letter[ch]["available"]:
                        alpha_letters.append(self.alphabet_by_letter[ch])
                if alpha_letters:
                    sequence.append({
                        "token": token,
                        "matched_gloss": f"FS-{'-'.join(l['letter'] for l in alpha_letters)}",
                        "match_type": "FINGERSPELL",
                        "supported": False,
                        "note": f"'{token}' is not in the local verified sign video dictionary; fingerspelling letter-by-letter.",
                        "media_url": None,
                        "letters": alpha_letters,
                    })
                else:
                    sequence.append({
                        "token": token,
                        "matched_gloss": token.upper(),
                        "match_type": "UNSUPPORTED",
                        "supported": False,
                        "note": f"No verified sign or alphabet handshape available for '{token}'.",
                        "media_url": None,
                        "letters": [],
                    })
            i += 1

        return {
            "input_text": text,
            "token_count": len(sequence),
            "verified_sign_count": sum(1 for item in sequence if item["match_type"] == "VERIFIED_SIGN"),
            "fingerspell_count": sum(1 for item in sequence if item["match_type"] == "FINGERSPELL"),
            "unsupported_count": sum(1 for item in sequence if item["match_type"] == "UNSUPPORTED"),
            "disclaimer": DISCLAIMER,
            "sequence": sequence,
        }
