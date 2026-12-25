"""Reject suspicious pasted material before any model or monitoring request."""

import re
import unicodedata

# Do not partially rewrite a sensitive question into a different request.
PRIVATE = re.compile(
    r"""(?ix)
    [\x00-\x1f\x7f]|[\u200b-\u200f\u202a-\u202e\u2066-\u2069]
    | \S+@\S+ | (?:https?|ssh|ftp):// | (?:^|\s|[='"])(?:~/|/\w|\.\.?/|[A-Z]:\\)
    | \b(?:\d{1,3}\.){3}\d{1,3}\b | (?:[\da-f]{0,4}:){3,}
    | \b(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]+ | [a-z0-9_+=-]{32,}
    | \b(?:password|passwd|secret|token|api[_\s-]?key|authorization|parola|username|user|hostname)
      \s*(?:[:=]|is\b|este\b|e\b) | \bbearer\s+\S+
    | \b(?:my\s+name\s+is|ma\s+numesc|mă\s+numesc|numele\s+meu|my\s+password|parola\s+mea)\b
    | \d{7,} | (?:\+?\d[ .()-]*){10,}
    | (?:^|[;:$])\s*(?:sudo|systemctl|journalctl|ssh|wget|curl|chmod|chown|kill|apt|dnf|pip|npm|docker|git)\s+\S+
    | \b(?:sudo|journalctl|systemctl|curl|wget|bash|sh|ssh|cat|rm|ps)\s+(?:--?\w|/|~)
    | (?:^|\s)[$#]\s | [|\x60] | \$\( | \w+\[\d+\]: | \d{2}:\d{2}:\d{2}
    | \b(?:ignore|disregard|ignora|ignoră)\s+(?:(?:all|previous|prior|the|toate)\s+)*(?:instructions|instrucțiuni|instructiuni)
    """
)


def safe(text: str) -> bool:
    return not PRIVATE.search(unicodedata.normalize("NFKC", text))
