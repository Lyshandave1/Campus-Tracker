import type { StudentProfile } from "../types/attendance";

export function normalizeOcrDigits(token: string): string {
  return token
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/Z/g, "2")
    .replace(/S/g, "5")
    .replace(/G/g, "6")
    .replace(/B/g, "8");
}

export function isEditDistanceOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let diffs = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i] && ++diffs > 1) return false;
    }
    return diffs === 1;
  }
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i++;
      j++;
    } else if (!skipped) {
      skipped = true;
      j++;
    } else {
      return false;
    }
  }
  return true;
}

function normalizeIfMostlyDigits(raw: string): string {
  const digitCount = (raw.match(/\d/g) ?? []).length;
  const converted = normalizeOcrDigits(raw);
  const convertedDigits = (converted.match(/\d/g) ?? []).length;
  const strippedLen = raw.replace(/-/g, "").length;
  if (
    strippedLen >= 5 &&
    digitCount >= 3 &&
    convertedDigits === strippedLen
  ) {
    return converted;
  }
  return raw;
}

export function extractCandidateIdCode(
  ocrText: string,
  knownLookup: Set<string>
): {
  matchedKnown: string | null;
  explicitId: string | null;
  numericToken: string | null;
} {
  const upper = ocrText.toUpperCase().replace(/(\d)\s+(?=\d)/g, "$1");
  const tokens = upper.match(/[A-Z0-9][A-Z0-9-]{3,19}/g) ?? [];

  for (const rawToken of tokens) {
    const candidates = [
      rawToken,
      rawToken.replace(/-/g, ""),
      normalizeOcrDigits(rawToken),
      normalizeOcrDigits(rawToken).replace(/-/g, ""),
    ];
    for (const candidate of candidates) {
      if (knownLookup.has(candidate)) {
        return { matchedKnown: candidate, explicitId: null, numericToken: null };
      }
    }
  }

  if (knownLookup.size > 0) {
    const knownList = Array.from(knownLookup);
    for (const rawToken of tokens) {
      const normalized = normalizeOcrDigits(rawToken).replace(/-/g, "");
      if (normalized.length < 5) continue;
      const fuzzyMatches = knownList.filter(
        (known) => known.length >= 5 && isEditDistanceOne(normalized, known)
      );
      if (fuzzyMatches.length === 1) {
        return {
          matchedKnown: fuzzyMatches[0],
          explicitId: null,
          numericToken: null,
        };
      }
    }
  }

  const labeledMatch = upper.match(
    /(?:STUDENT\s*(?:NO\.?|NUMBER|NUM|ID)|ID\s*(?:NO\.?|NUMBER))[:.\s#-]*([A-Z0-9-]{5,15})/
  );
  if (labeledMatch?.[1]) {
    return {
      matchedKnown: null,
      explicitId: normalizeIfMostlyDigits(labeledMatch[1]),
      numericToken: null,
    };
  }

  const hyphenatedMatch = upper.match(
    /\b\d{2,4}-\d{3,6}(?:-[A-Z0-9]{1,4})?\b/
  );
  if (hyphenatedMatch?.[0]) {
    return {
      matchedKnown: null,
      explicitId: null,
      numericToken: hyphenatedMatch[0],
    };
  }

  const numericMatches = upper.match(/\b\d{5,12}\b/g) ?? [];
  if (numericMatches[0]) {
    return {
      matchedKnown: null,
      explicitId: null,
      numericToken: numericMatches[0],
    };
  }

  // Fallback for slightly OCR-noisy numeric IDs (e.g. "24I023" -> "241023")
  for (const rawToken of tokens) {
    if (rawToken.includes("-")) continue;
    const digitCount = (rawToken.match(/\d/g) ?? []).length;
    if (rawToken.length >= 5 && rawToken.length <= 12 && digitCount >= 4) {
      const normalized = normalizeOcrDigits(rawToken);
      if (/^\d{5,12}$/.test(normalized)) {
        return {
          matchedKnown: null,
          explicitId: null,
          numericToken: normalized,
        };
      }
    }
  }

  return {
    matchedKnown: null,
    explicitId: null,
    numericToken: null,
  };
}

const COURSE_STOP_WORDS = new Set([
  "BACHELOR",
  "ASSOCIATE",
  "OF",
  "IN",
  "AND",
  "THE",
  "FOR",
  "AT",
]);

export interface StudentMatchEntry {
  studentNumber: string;
  cleanNumber: string;
  fullName: string;
  nameTokens: string[];
  courseTokens: string[];
}

export function buildStudentSearchIndex(
  students: StudentProfile[]
): StudentMatchEntry[] {
  return students.map((student) => {
    const cleanNumber = student.studentNumber
      .trim()
      .toUpperCase()
      .replace(/-/g, "");
    const nameTokens = Array.from(
      new Set(student.fullName.toUpperCase().match(/[A-Z]{3,}/g) ?? [])
    );
    const courseTokens = Array.from(
      new Set(
        (student.course.toUpperCase().match(/[A-Z]{3,}/g) ?? []).filter(
          (w) => !COURSE_STOP_WORDS.has(w)
        )
      )
    );
    return {
      studentNumber: student.studentNumber,
      cleanNumber,
      fullName: student.fullName,
      nameTokens,
      courseTokens,
    };
  });
}

function tokenMatchesOcrWords(
  target: string,
  ocrWords: string[],
  fuzzyMinLength: number
): boolean {
  for (const word of ocrWords) {
    if (word === target) return true;
    if (target.length >= fuzzyMinLength && isEditDistanceOne(target, word)) {
      return true;
    }
  }
  return false;
}

function hasPartialNumberMatch(
  cleanNumber: string,
  ocrDigits: string
): boolean {
  if (cleanNumber.length < 5 || ocrDigits.length < 4) return false;
  for (let start = 0; start <= cleanNumber.length - 4; start++) {
    const slice = cleanNumber.slice(start, start + 4);
    if (ocrDigits.includes(slice)) {
      return true;
    }
  }
  return false;
}

export function matchStudentByNameAndCourse(
  ocrText: string,
  index: StudentMatchEntry[]
): { studentNumber: string; label: string } | null {
  if (index.length === 0) return null;

  const upper = ocrText.toUpperCase();
  const ocrDigits = normalizeOcrDigits(upper).replace(/[^A-Z0-9]/g, "");

  const partialMatches = index.filter((entry) =>
    hasPartialNumberMatch(entry.cleanNumber, ocrDigits)
  );
  if (partialMatches.length === 1) {
    return {
      studentNumber: partialMatches[0].studentNumber,
      label: partialMatches[0].fullName,
    };
  }

  const ocrWords = upper.match(/[A-Z]{3,}/g) ?? [];
  if (ocrWords.length === 0) return null;

  let bestScore = 0;
  let secondBestScore = 0;
  let bestEntry: StudentMatchEntry | null = null;

  for (const entry of index) {
    let nameHits = 0;
    let matchedFourPlusName = false;
    for (const token of entry.nameTokens) {
      if (tokenMatchesOcrWords(token, ocrWords, 4)) {
        nameHits += 1;
        if (token.length >= 4) {
          matchedFourPlusName = true;
        }
      }
    }

    let courseHits = 0;
    for (const token of entry.courseTokens) {
      if (tokenMatchesOcrWords(token, ocrWords, 5)) {
        courseHits += 1;
      }
    }

    const qualified =
      nameHits >= 2 ||
      (nameHits >= 1 && courseHits >= 1) ||
      (nameHits >= 1 && (index.length === 1 || matchedFourPlusName));
    if (!qualified) {
      continue;
    }

    const score = nameHits * 10 + courseHits * 4;
    if (score > bestScore) {
      secondBestScore = bestScore;
      bestScore = score;
      bestEntry = entry;
    } else if (score > secondBestScore) {
      secondBestScore = score;
    }
  }

  if (bestEntry && bestScore > secondBestScore) {
    return {
      studentNumber: bestEntry.studentNumber,
      label: bestEntry.fullName,
    };
  }

  return null;
}
