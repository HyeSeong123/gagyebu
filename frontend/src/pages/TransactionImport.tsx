import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import api, { setAuthToken } from '../api';

type CellValue = string | number | Date | null;
type Row = CellValue[];

type StandardField = {
  key: string;
  label: string;
  required?: boolean;
};

type MemberOption = {
  id: number;
  display_name: string;
  full_name?: string | null;
};

type AccountOption = {
  id: number;
  name: string;
  bank_name: string | null;
  account_number_last4: string | null;
  is_active: number;
};

type ImportRow = {
  occurred_at: string;
  amount: number;
  counterparty?: string | null;
  description?: string | null;
  user_memo?: string | null;
};

type ImportSummary = {
  inserted: number;
  duplicates: number;
  matched_count?: number;
};

type MatchedPreview = {
  occurred_at: string;
  amount: number;
  counterparty?: string | null;
  description?: string | null;
  user_memo?: string | null;
};

type ImportMeta = {
  accountLast4?: string | null;
  accountLast6?: string | null;
  memberName?: string | null;
};

const UI_FIELDS: StandardField[] = [
  { key: 'date', label: '거래일시', required: true },
  { key: 'amount', label: '거래금액', required: true },
  { key: 'balance', label: '잔액' },
  { key: 'counterparty', label: '보낸분/받는분' },
  { key: 'description', label: '적요' },
  { key: 'user_memo', label: '사용자 메모' },
];

const INTERNAL_FIELDS: StandardField[] = [
  ...UI_FIELDS,
];

const HEADER_ALIASES: Record<string, string[]> = {
  date: ['거래일시', '거래일자', '거래 시간', '거래시간', '거래일', '이용일자'],
  amount: ['거래금액', '거래 금액', '금액'],
  balance: ['잔액', '거래후 잔액', '거래 후 잔액'],
  description: ['적요', '거래내용', '내용', '송금메모', '메모', '이용가맹점', '이용 가맹점'],
  user_memo: ['사용자메모', '사용자 메모', '개인메모'],
  counterparty: ['보낸분/받는분', '보낸분', '받는분', '상대계좌예금주명', '이용가맹점', '이용 가맹점'],
};

const SPLIT_AMOUNT_ALIASES = {
  withdrawal: ['출금', '출금액', '출금(원)'],
  deposit: ['입금', '입금액', '입금(원)'],
};

const HEADER_KEYWORDS = [
  '거래일시',
  '거래일자',
  '거래시간',
  '입금',
  '출금',
  '거래금액',
  '잔액',
  '적요',
  '거래내용',
  '송금메모',
  '거래구분',
  '보낸분/받는분',
];

const normalizeText = (value: unknown) => String(value ?? '').replace(/\s+/g, '');

const parseNumberValue = (value: unknown) => {
  const cleaned = String(value ?? '').replace(/[, ]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatDateValue = (value: unknown) => {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 19).replace('T', ' ');
  }
  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return String(value);
    const yyyy = String(parsed.y).padStart(4, '0');
    const mm = String(parsed.m).padStart(2, '0');
    const dd = String(parsed.d).padStart(2, '0');
    const hh = String(parsed.H).padStart(2, '0');
    const min = String(parsed.M).padStart(2, '0');
    const ss = String(parsed.S).padStart(2, '0');
    if (parsed.H || parsed.M || parsed.S) {
      return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
    }
    return `${yyyy}-${mm}-${dd}`;
  }
  return String(value ?? '');
};

const normalizeOccurredAt = (value: string) => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (/^\d{10,13}$/.test(trimmed)) {
    const num = Number(trimmed);
    const ms = trimmed.length === 10 ? num * 1000 : num;
    if (Number.isFinite(ms)) return formatDateValue(new Date(ms));
  }
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (isoMatch) return `${isoMatch[1]} ${isoMatch[2]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed} 00:00:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  return trimmed;
};

const formatSignedNumber = (value: unknown) => {
  if (typeof value !== 'number') return String(value ?? '');
  if (value > 0) return `+${value}`;
  return String(value);
};

const parseCsv = (text: string): Row[] => {
  const rows: Row[] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (ch === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (ch === ',' && !inQuotes) {
      row.push(current);
      current = '';
      continue;
    }

    if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(current);
      if (row.some((cell) => cell.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      current = '';
      continue;
    }

    current += ch;
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current);
    if (row.some((cell) => cell.trim() !== '')) {
      rows.push(row);
    }
  }

  return rows;
};

const stripTags = (value: string) =>
  value
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const extractHtmlTableRowsByRegex = (html: string): Row[] => {
  const rows: Row[] = [];
  const trMatches = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const tr of trMatches) {
    const cellMatches = tr.match(/<(td|th)[^>]*>[\s\S]*?<\/(td|th)>/gi) || [];
    if (cellMatches.length === 0) continue;
    const cells = cellMatches.map((cell) => {
      const inner = cell.replace(/^[\s\S]*?>/i, '').replace(/<\/(td|th)>$/i, '');
      return stripTags(inner);
    });
    if (cells.some((cell) => cell.trim() !== '')) {
      rows.push(cells);
    }
  }
  return rows;
};

const normalizeRows = (parsed: Row[]): Row[] => {
  const flat = parsed.flatMap((row) => row.map((cell) => String(cell ?? '')));
  const joined = flat.join('');
  const hasHtml =
    flat.some((cell) => cell.includes('<table') || cell.includes('<tr')) ||
    joined.includes('<table') ||
    joined.includes('<tr');

  if (hasHtml) {
    const extracted = extractHtmlTableRowsByRegex(joined);
    if (extracted.length > 1) return extracted;
  }
  return parsed;
};

const scoreHeaderRow = (row: Row) => {
  const text = normalizeText(row.join(' '));
  const keywordScore = HEADER_KEYWORDS.reduce(
    (score, key) => (text.includes(normalizeText(key)) ? score + 1 : score),
    0,
  );
  const nonEmptyCount = row.filter((cell) => String(cell ?? '').trim() !== '').length;
  const densityScore = nonEmptyCount >= 5 ? 1 : 0;
  return keywordScore + densityScore;
};

const findHeaderIndex = (rows: Row[]) => {
  let bestIndex = 0;
  let bestScore = -1;
  const maxCheck = Math.min(rows.length, 30);
  for (let i = 0; i < maxCheck; i += 1) {
    const score = scoreHeaderRow(rows[i]);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  return bestScore >= 2 ? bestIndex : 0;
};

const scoreHeader = (header: Row | undefined) => {
  if (!header) return 0;
  const text = normalizeText(header.join(' '));
  return HEADER_KEYWORDS.reduce(
    (score, key) => (text.includes(normalizeText(key)) ? score + 1 : score),
    0,
  );
};

const pickBestSheet = (workbook: XLSX.WorkBook) => {
  let bestRows: Row[] = [];
  let bestScore = -1;
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    fillMergedCells(sheet);
    const parsed = XLSX.utils.sheet_to_json<CellValue[]>(sheet, { header: 1, defval: '' });
    const normalized = normalizeRows(parsed);
    if (normalized.length === 0) continue;
    const headerIndex = findHeaderIndex(normalized);
    const header = normalized[headerIndex];
    const score = scoreHeader(header);
    if (score > bestScore) {
      bestScore = score;
      bestRows = normalized;
    }
  }
  return bestRows;
};

const fillMergedCells = (sheet: XLSX.WorkSheet) => {
  const merges = (sheet as XLSX.WorkSheet & { '!merges'?: XLSX.Range[] })['!merges'];
  if (!merges || merges.length === 0) return;
  for (const merge of merges) {
    const startAddr = XLSX.utils.encode_cell(merge.s);
    const startCell = (sheet as XLSX.WorkSheet & Record<string, XLSX.CellObject>)[startAddr];
    if (!startCell || startCell.v === undefined || startCell.v === null) continue;
    for (let r = merge.s.r; r <= merge.e.r; r += 1) {
      for (let c = merge.s.c; c <= merge.e.c; c += 1) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const existing = (sheet as XLSX.WorkSheet & Record<string, XLSX.CellObject>)[addr];
        if (!existing || existing.v === undefined || existing.v === null || existing.v === '') {
          (sheet as XLSX.WorkSheet & Record<string, XLSX.CellObject>)[addr] = {
            t: startCell.t,
            v: startCell.v,
          } as XLSX.CellObject;
        }
      }
    }
  }
};

const isShinhanCardSheet = (rows: Row[], fileName: string) => {
  const normalizedName = normalizeText(fileName);
  if (normalizedName.includes('신한카드')) return true;
  const row4 = rows[3] || [];
  const a4 = normalizeText(row4[0] ?? '');
  const d4 = normalizeText(row4[3] ?? '');
  const e4 = normalizeText(row4[4] ?? '');
  return a4.includes('신한카드') && (d4.includes('신한은행') || e4.includes('신한은행'));
};

const buildShinhanCardRows = (rows: Row[]) => {
  const isDateLike = (value: CellValue) => {
    if (value instanceof Date) return true;
    if (typeof value === 'number') {
      const parsed = XLSX.SSF.parse_date_code(value);
      return !!parsed && !!parsed.y && !!parsed.m && !!parsed.d;
    }
    const text = String(value ?? '').trim();
    if (!text) return false;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return true;
    if (/^\d{4}\.\d{2}\.\d{2}$/.test(text)) return true;
    if (/^\d{4}\/\d{2}\/\d{2}$/.test(text)) return true;
    if (/^\d{2}\.\d{2}$/.test(text)) return true;
    if (/^\d{2}\/\d{2}$/.test(text)) return true;
    return false;
  };
  const normalizeCell = (value: CellValue) =>
    String(value ?? '')
      .replace(/\s+/g, '')
      .replace(/\u0000/g, '')
      .trim();

  const rowHasText = (row: Row, text: string) => {
    const needle = normalizeCell(text);
    if (!needle) return false;
    return row.some((cell) => normalizeCell(cell).includes(needle));
  };

  const headerIndex = rows.findIndex(
    (row) => rowHasText(row, '이용일자') && rowHasText(row, '이용가맹점'),
  );

  const dataSeedIndex = headerIndex >= 0 ? headerIndex + 1 : 0;
  const nonEmptyRows = rows
    .slice(dataSeedIndex)
    .filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''));
  const firstDateRowIndex = nonEmptyRows.findIndex((row) => row.some((cell) => isDateLike(cell)));
  const startIndex =
    firstDateRowIndex >= 0 ? dataSeedIndex + firstDateRowIndex : dataSeedIndex;
  const dataRows = rows
    .slice(startIndex)
    .filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''))
    .filter((row) => {
      if (row.some((cell) => isDateLike(cell))) return true;
      const text = row.map((cell) => normalizeCell(cell)).join(' ');
      if (!text) return false;
      if (text.includes('소계') || text.includes('합계') || text.includes('없습니다')) return false;
      return false;
    });
  const maxCols = dataRows.reduce((max, row) => Math.max(max, row.length), 0);
  const firstDateRow = dataRows.find((row) => row.some((cell) => isDateLike(cell))) || [];
  const dateColIndex = firstDateRow.findIndex((cell) => isDateLike(cell));
  const headerRow: Row = Array.from({ length: Math.max(1, maxCols) }).map(() => '');
  if (dateColIndex >= 0) headerRow[dateColIndex] = '이용일자';
  return [headerRow, ...dataRows];
};

const getHeaderIndexOverride = (fileName: string) => {
  const name = fileName.replace(/\s+/g, '');
  if (name.includes('토스')) return 8;
  if (name.includes('신한은행')) return 6;
  if (name.includes('기업은행') || name.includes('거래내역조회_입출식')) return 5;
  if (name.includes('KB_거래내역조회') || name.includes('국민은행')) return 4;
  return null;
};

const extractAccountDigits = (value: string) => {
  const digits = value.replace(/\D/g, '');
  return digits || '';
};

const extractLabeledValue = (value: string) => {
  const parts = value.split(/[:：]/);
  if (parts.length < 2) return '';
  return parts.slice(1).join(':').trim();
};

const extractLabeledAccount = (value: string) => {
  const match = value.match(/계좌번호\s*[:：]\s*([0-9-]+)/);
  return match ? match[1].trim() : '';
};

const extractLabeledMember = (value: string) => {
  const match = value.match(
    /(예금주명|예금주|이름|성명)\s*[:：]\s*(.+?)(?=\s+(?:예금주명|예금주|이름|성명|계좌번호)\s*[:：]|$)/,
  );
  return match ? match[2].trim() : '';
};

const normalizeMemberName = (value: string) =>
  value
    .replace(/^(예금주명|예금주|이름|성명)[:\s]*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeNameForMatch = (value: string) =>
  normalizeMemberName(value).replace(/님$/g, '').replace(/\s+/g, '');

const extractImportMeta = (rows: Row[], fileName: string): ImportMeta => {
  const name = fileName.replace(/\s+/g, '');
  const getCell = (rowIndex: number, colIndex: number) => {
    const row = rows[rowIndex] || [];
    if (colIndex < row.length) return String(row[colIndex] ?? '').trim();
    if (row.length === 1) return String(row[0] ?? '').trim();
    return '';
  };

  const toMeta = (accountValue: string, memberValue: string) => {
    const accountFromLabel = extractLabeledAccount(accountValue);
    const memberFromAccountLabel = extractLabeledMember(accountValue);
    const memberFromLabel = extractLabeledMember(memberValue);
    const accountRaw = accountFromLabel || accountValue;
    const memberRaw = memberFromLabel || memberFromAccountLabel || memberValue;
    const digits = extractAccountDigits(accountRaw);
    const accountLast4 = digits.length >= 4 ? digits.slice(-4) : null;
    const accountLast6 = digits.length >= 6 ? digits.slice(-6) : null;
    const memberName = normalizeMemberName(memberRaw);
    return {
      accountLast4,
      accountLast6,
      memberName: memberName || null,
      score: (accountLast4 ? 2 : 0) + (accountLast6 ? 1 : 0) + (memberName ? 2 : 0),
    };
  };

  const candidates = [
    {
      key: '기업',
      meta: toMeta(getCell(1, 0), getCell(2, 0)), // A2/A3
    },
    {
      key: '신한',
      meta: toMeta(getCell(2, 1), ''), // B3
    },
    {
      key: '신한카드',
      meta: toMeta(getCell(3, 3), ''), // D4 (merged with E4)
    },
    {
      key: '토스',
      meta: toMeta(getCell(2, 2), getCell(1, 2)), // C3/C2
    },
    {
      key: '국민',
      meta: toMeta(getCell(1, 1), ''), // B2
    },
  ];

  const preferredOrder = (() => {
    if (name.includes('기업')) return ['기업', '신한카드', '신한', '토스', '국민'];
    if (name.includes('신한카드')) return ['신한카드', '신한', '기업', '토스', '국민'];
    if (name.includes('신한')) return ['신한', '신한카드', '기업', '토스', '국민'];
    if (name.includes('토스')) return ['토스', '기업', '신한', '국민'];
    if (name.includes('국민') || name.includes('KB_')) return ['국민', '기업', '신한', '토스'];
    return ['기업', '신한카드', '신한', '토스', '국민'];
  })();

  let best = null as
    | { key: string; meta: ReturnType<typeof toMeta> }
    | null;
  for (const key of preferredOrder) {
    const found = candidates.find((candidate) => candidate.key === key);
    if (!found) continue;
    if (!best || found.meta.score > best.meta.score) best = found;
  }

  if (best && (best.meta.accountLast4 || best.meta.accountLast6 || best.meta.memberName)) {
    return {
      accountLast4: best.meta.accountLast4,
      accountLast6: best.meta.accountLast6,
      memberName: best.meta.memberName,
    };
  }

  let fallbackAccount = '';
  let fallbackMember = '';
  for (let r = 0; r < Math.min(rows.length, 15); r += 1) {
    const row = rows[r] || [];
    for (let c = 0; c < Math.min(row.length, 8); c += 1) {
      const cell = String(row[c] ?? '').trim();
      if (!cell) continue;
      if (!fallbackAccount && cell.includes('계좌번호')) {
        const labeled = extractLabeledAccount(cell);
        const valuePart = extractLabeledValue(cell);
        fallbackAccount = labeled || valuePart || cell;
      }
      if (
        !fallbackMember &&
        (cell.includes('예금주') || cell.includes('예금주명') || cell.includes('이름') || cell.includes('성명'))
      ) {
        const labeled = extractLabeledMember(cell);
        const valuePart = extractLabeledValue(cell);
        fallbackMember = labeled || valuePart || cell;
      }
    }
  }

  if (fallbackAccount || fallbackMember) {
    const meta = toMeta(fallbackAccount, fallbackMember);
    return {
      accountLast4: meta.accountLast4,
      accountLast6: meta.accountLast6,
      memberName: meta.memberName,
    };
  }

  return {};
};

const guessMapping = (
  header: Row | undefined,
  fields: StandardField[],
  options?: { preferSplitAmount?: boolean },
) => {
  const map: Record<string, string> = {};
  for (const field of fields) {
    map[field.key] = '';
  }
  if (!header) return map;

  const normalizedHeader = header.map((cell) => normalizeText(cell).toLowerCase());
  const findIndex = (aliases: string[]) => {
    for (const alias of aliases) {
      const needle = normalizeText(alias).toLowerCase();
      const idx = normalizedHeader.findIndex((cell) => cell.includes(needle));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  for (const field of fields) {
    const aliases = HEADER_ALIASES[field.key] || [];
    const idx = findIndex(aliases);
    if (idx >= 0) map[field.key] = String(idx);
  }

  const depositIdx = findIndex(SPLIT_AMOUNT_ALIASES.deposit);
  const withdrawalIdx = findIndex(SPLIT_AMOUNT_ALIASES.withdrawal);
  if (options?.preferSplitAmount && depositIdx >= 0 && withdrawalIdx >= 0) {
    map.amount = '__auto_split__';
  } else if (map.amount === '' && depositIdx >= 0 && withdrawalIdx >= 0) {
    map.amount = '__auto_split__';
  }

  return map;
};

const findSplitAmountIndices = (header: Row | undefined) => {
  if (!header) return { depositIdx: -1, withdrawalIdx: -1 };
  const normalizedHeader = header.map((cell) => normalizeText(cell).toLowerCase());
  const findIndex = (aliases: string[]) => {
    for (const alias of aliases) {
      const needle = normalizeText(alias).toLowerCase();
      const idx = normalizedHeader.findIndex((cell) => cell.includes(needle));
      if (idx >= 0) return idx;
    }
    return -1;
  };
  return {
    depositIdx: findIndex(SPLIT_AMOUNT_ALIASES.deposit),
    withdrawalIdx: findIndex(SPLIT_AMOUNT_ALIASES.withdrawal),
  };
};

export default function TransactionImport() {
  const navigate = useNavigate();
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [headerIndex, setHeaderIndex] = useState(0);
  const [preferSplitAmount, setPreferSplitAmount] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importInfo, setImportInfo] = useState<string | null>(null);
  const [duplicateRows, setDuplicateRows] = useState<ImportRow[]>([]);
  const [matchedPreview, setMatchedPreview] = useState<MatchedPreview[]>([]);
  const [matchedCount, setMatchedCount] = useState<number | null>(null);
  const [toInsertCount, setToInsertCount] = useState<number | null>(null);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [showResultModal, setShowResultModal] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);
  const [detectedAccountLast4, setDetectedAccountLast4] = useState<string | null>(null);
  const [detectedAccountLast6, setDetectedAccountLast6] = useState<string | null>(null);
  const [detectedMemberName, setDetectedMemberName] = useState<string | null>(null);
  const [isShinhanCardImport, setIsShinhanCardImport] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
    if (!token) return;

    const loadMembers = async () => {
      setMemberError(null);
      try {
        const res = await api.get('/household-members');
        setMembers(res.data ?? []);
      } catch (err) {
        setMemberError('구성원 목록을 불러오지 못했습니다.');
      }
    };

    loadMembers();
  }, []);

  const buildInstallmentSuffix = (row: Row) => {
    if (!isShinhanCardImport) return '';
    const term = parseNumberValue(row[4]);
    const turn = parseNumberValue(row[5]);
    const remaining = parseNumberValue(row[9]);
    const parts: string[] = [];
    if (term > 0 || turn > 0) {
      if (term > 0 && turn > 0) {
        parts.push(`할부 ${term}개월 ${turn}회차`);
      } else if (term > 0) {
        parts.push(`할부 ${term}개월`);
      } else {
        parts.push(`할부 ${turn}회차`);
      }
    }
    if (remaining > 0) {
      parts.push(`남은 ${remaining.toLocaleString()}원`);
    }
    if (parts.length === 0) return '';
    return ` (${parts.join(', ')})`;
  };

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
    if (!token || !selectedMemberId) {
      setAccounts([]);
      setSelectedAccountId('');
      return;
    }

    const loadAccounts = async () => {
      setMemberError(null);
      try {
        const res = await api.get(`/household-members/${selectedMemberId}/accounts`);
        const list = (res.data ?? []).filter((item: AccountOption) => item.is_active);
        setAccounts(list);
      } catch (err) {
        setMemberError('계좌 목록을 불러오지 못했습니다.');
      }
    };

    loadAccounts();
  }, [selectedMemberId]);

  const applyRows = (incoming: Row[], overrideIndex: number | null, currentFileName: string) => {
    const normalized = normalizeRows(incoming);
    const shinhanCard = isShinhanCardSheet(normalized, currentFileName);
    const rowsForImport = shinhanCard ? buildShinhanCardRows(normalized) : normalized;
    let headerRowIndex = findHeaderIndex(normalized);
    if (overrideIndex !== null && overrideIndex < normalized.length) {
      const overrideScore = scoreHeaderRow(normalized[overrideIndex]);
      headerRowIndex = overrideScore >= 2 ? overrideIndex : headerRowIndex;
    }
    if (shinhanCard) {
      headerRowIndex = 0;
      setHasHeader(true);
      setPreferSplitAmount(false);
        setMapping({
          date: '0',
          amount: '__sum_g_h__',
          balance: '',
          counterparty: '2',
          description: '2',
          user_memo: '',
        });
      }
      setIsShinhanCardImport(shinhanCard);
      setRows(rowsForImport);
      setHeaderIndex(headerRowIndex);
    const meta = extractImportMeta(normalized, currentFileName);
    setDetectedAccountLast4(meta.accountLast4 ?? null);
    setDetectedAccountLast6(meta.accountLast6 ?? null);
    setDetectedMemberName(meta.memberName ?? null);
  };

  const readXlsx = (file: File, overrideIndex: number | null) => {
    const reader = new FileReader();
    reader.onerror = () => setError('파일을 읽는 중 오류가 발생했습니다.');
    reader.onload = () => {
      try {
        const data = new Uint8Array(reader.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        const bestRows = pickBestSheet(workbook);
        applyRows(bestRows, overrideIndex, file.name);
      } catch (err) {
        setError('파일을 읽는 중 오류가 발생했습니다.');
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const readHtmlXls = (file: File, overrideIndex: number | null) => {
    const reader = new FileReader();
    reader.onerror = () => setError('파일을 읽는 중 오류가 발생했습니다.');
    reader.onload = () => {
      const text = String(reader.result ?? '');
      if (!text.includes('<table') && !text.includes('<tr')) {
        readXlsx(file, overrideIndex);
        return;
      }
      const parsed = extractHtmlTableRowsByRegex(text);
      if (parsed.length === 0) {
        readXlsx(file, overrideIndex);
        return;
      }
      applyRows(parsed, overrideIndex, file.name);
    };
    reader.readAsText(file);
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setRows([]);
    setFileName('');
    setPreferSplitAmount(false);
    setImportError(null);
    setImportInfo(null);
    setDuplicateRows([]);
    setToInsertCount(null);
    setImportSummary(null);
    setShowResultModal(false);
    setResultError(null);
    setSelectedMemberId('');
    setSelectedAccountId('');
    setMapping({});
    setDetectedAccountLast4(null);
    setDetectedAccountLast6(null);
    setDetectedMemberName(null);
    setIsShinhanCardImport(false);
    setFileName(file.name);
    const headerIndexOverride = getHeaderIndexOverride(file.name);
    const normalizedName = file.name.replace(/\s+/g, '');
    const preferSplit =
      normalizedName.includes('신한은행') ||
      normalizedName.includes('KB_거래내역조회') ||
      normalizedName.includes('국민은행') ||
      normalizedName.includes('기업은행') ||
      normalizedName.includes('거래내역조회_입출식');
    setPreferSplitAmount(preferSplit);

    const ext = file.name.toLowerCase().split('.').pop();
    if (ext === 'csv') {
      const reader = new FileReader();
      reader.onerror = () => setError('파일을 읽는 중 오류가 발생했습니다.');
      reader.onload = () => {
        const text = String(reader.result ?? '');
        const parsed = parseCsv(text);
        applyRows(parsed, headerIndexOverride, file.name);
      };
      reader.readAsText(file);
      return;
    }

    if (ext === 'xlsx') {
      readXlsx(file, headerIndexOverride);
      return;
    }

    if (ext === 'xls') {
      readHtmlXls(file, headerIndexOverride);
      return;
    }

    setError('지원하지 않는 파일 형식입니다. CSV, XLS, XLSX만 가능합니다.');
  };

  const handleContinueUpload = () => {
    setShowResultModal(false);
    setResultError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleViewAssets = () => {
    const targetMemberId =
      selectedMemberId || (members.length === 1 ? String(members[0].id) : '');
    if (!targetMemberId) {
      setResultError('구성원을 먼저 선택해주세요.');
      return;
    }
    setResultError(null);
    setShowResultModal(false);
    navigate(`/assets/member/${targetMemberId}`);
  };

  const trimmedRows = useMemo(() => {
    if (!hasHeader || rows.length === 0) return rows;
    const headerRow = rows[headerIndex] ?? [];
    const findFirst = (row: Row) => row.findIndex((cell) => String(cell ?? '').trim() !== '');
    const findLast = (row: Row) => {
      for (let i = row.length - 1; i >= 0; i -= 1) {
        if (String(row[i] ?? '').trim() !== '') return i;
      }
      return -1;
    };

    let start = findFirst(headerRow);
    let end = findLast(headerRow);
    if (start === -1 || end === -1) return rows;

    const sampleRows = rows.slice(headerIndex + 1, headerIndex + 11);
    for (const row of sampleRows) {
      const rowStart = findFirst(row);
      const rowEnd = findLast(row);
      if (rowStart !== -1) start = Math.min(start, rowStart);
      if (rowEnd !== -1) end = Math.max(end, rowEnd);
    }

    if (start === 0 && end === Math.max(headerRow.length - 1, 0)) return rows;

    return rows.map((row) => row.slice(start, end + 1));
  }, [rows, headerIndex, hasHeader]);

  const header = hasHeader ? trimmedRows[headerIndex] : undefined;
  const bodyRows = hasHeader ? trimmedRows.slice(headerIndex + 1) : trimmedRows;
  const paddedRows = useMemo(() => {
    if (!header) return bodyRows;
    const targetLen = header.length;
    return bodyRows.map((row) => {
      if (row.length >= targetLen) return row;
      return [...row, ...Array.from({ length: targetLen - row.length }, () => '')];
    });
  }, [bodyRows, header]);
  const previewRows = paddedRows.slice(0, 20);

  const visibleFields = useMemo(() => UI_FIELDS, []);
  const splitAmountIndices = useMemo(() => findSplitAmountIndices(header), [header]);
  const hasSplitAmounts =
    splitAmountIndices.depositIdx >= 0 && splitAmountIndices.withdrawalIdx >= 0;

  const columns = useMemo(() => {
    if (trimmedRows.length === 0) return [];
    if (hasHeader && header) {
      return header.map((cell, idx) => ({
        id: String(idx),
        label: `${String(cell ?? '컬럼').trim()} (${idx + 1})`,
      }));
    }
    const maxLen = Math.max(...trimmedRows.map((row) => row.length));
    return Array.from({ length: maxLen }, (_, idx) => ({
      id: String(idx),
      label: `컬럼 ${idx + 1}`,
    }));
  }, [trimmedRows, hasHeader, header]);

  const mappedPreviewRows = useMemo(() => {
    if (!header || paddedRows.length === 0) return [];
    const getIndex = (key: string) => {
      const value = mapping[key];
      if (!value) return -1;
      const idx = Number(value);
      return Number.isFinite(idx) ? idx : -1;
    };
    const getCell = (row: Row, idx: number) => (idx >= 0 ? row[idx] : '');
    const buildAmount = (row: Row) => {
      const amountMapping = mapping.amount;
      if (!amountMapping) return '';
      if (amountMapping === '__sum_g_h__') {
        const gValue = parseNumberValue(getCell(row, 6));
        const hValue = parseNumberValue(getCell(row, 7));
        const sum = gValue + hValue;
        return sum === 0 ? '' : -sum;
      }
      if (amountMapping === '__auto_split__') {
        const deposit = parseNumberValue(getCell(row, splitAmountIndices.depositIdx));
        const withdrawal = parseNumberValue(getCell(row, splitAmountIndices.withdrawalIdx));
        if (deposit > 0) return deposit;
        if (withdrawal > 0) return -withdrawal;
        return '';
      }

      const amountIdx = getIndex('amount');
      if (amountIdx < 0) return '';
      const value = parseNumberValue(getCell(row, amountIdx));
      const label = normalizeText(header[amountIdx] ?? '');
      if (label.includes(normalizeText('출금'))) return -Math.abs(value);
      if (label.includes(normalizeText('입금'))) return Math.abs(value);
      return value;
    };
    const buildCounterparty = (row: Row) => {
      const counterpartyIdx = getIndex('counterparty');
      return String(getCell(row, counterpartyIdx) ?? '').trim();
    };
    const buildDescription = (row: Row) => {
      const descriptionIdx = getIndex('description');
      const base = String(getCell(row, descriptionIdx) ?? '').trim();
      const suffix = buildInstallmentSuffix(row);
      if (!suffix) return base;
      if (!base) return suffix.trim();
      return `${base}${suffix}`;
    };
    const buildUserMemo = (row: Row) => {
      const memoIdx = getIndex('user_memo');
      return String(getCell(row, memoIdx) ?? '').trim();
    };

    const mappedRows = paddedRows.map((row) => {
      const dateValue = formatDateValue(getCell(row, getIndex('date')));
      const occurredAt = normalizeOccurredAt(String(dateValue || ''));
      return {
        date: dateValue,
        occurred_at: occurredAt,
        amount: buildAmount(row),
        balance:
          getIndex('balance') >= 0 ? parseNumberValue(getCell(row, getIndex('balance'))) : '',
        counterparty: buildCounterparty(row),
        description: buildDescription(row),
        user_memo: buildUserMemo(row),
      };
    });

    return mappedRows.slice(0, 20);
    }, [header, paddedRows, mapping, splitAmountIndices, isShinhanCardImport]);

  const mappedRows = useMemo(() => {
    if (!header || paddedRows.length === 0) return [];
    const getIndex = (key: string) => {
      const value = mapping[key];
      if (!value) return -1;
      const idx = Number(value);
      return Number.isFinite(idx) ? idx : -1;
    };
    const getCell = (row: Row, idx: number) => (idx >= 0 ? row[idx] : '');
    const buildAmount = (row: Row) => {
      const amountMapping = mapping.amount;
      if (!amountMapping) return null;
      if (amountMapping === '__sum_g_h__') {
        const gValue = parseNumberValue(getCell(row, 6));
        const hValue = parseNumberValue(getCell(row, 7));
        const sum = gValue + hValue;
        return sum === 0 ? null : -sum;
      }
      if (amountMapping === '__auto_split__') {
        const deposit = parseNumberValue(getCell(row, splitAmountIndices.depositIdx));
        const withdrawal = parseNumberValue(getCell(row, splitAmountIndices.withdrawalIdx));
        if (deposit > 0) return deposit;
        if (withdrawal > 0) return -withdrawal;
        return null;
      }

      const amountIdx = getIndex('amount');
      if (amountIdx < 0) return null;
      const value = parseNumberValue(getCell(row, amountIdx));
      const label = normalizeText(header[amountIdx] ?? '');
      if (label.includes(normalizeText('출금'))) return -Math.abs(value);
      if (label.includes(normalizeText('입금'))) return Math.abs(value);
      return value;
    };
    const buildCounterparty = (row: Row) => {
      const counterpartyIdx = getIndex('counterparty');
      return String(getCell(row, counterpartyIdx) ?? '').trim();
    };
    const buildDescription = (row: Row) => {
      const descriptionIdx = getIndex('description');
      const base = String(getCell(row, descriptionIdx) ?? '').trim();
      const suffix = buildInstallmentSuffix(row);
      if (!suffix) return base;
      if (!base) return suffix.trim();
      return `${base}${suffix}`;
    };
    const buildUserMemo = (row: Row) => {
      const memoIdx = getIndex('user_memo');
      return String(getCell(row, memoIdx) ?? '').trim();
    };

    return paddedRows.map((row) => {
      const dateValue = formatDateValue(getCell(row, getIndex('date')));
      const occurredAt = normalizeOccurredAt(String(dateValue || ''));
      return {
        date: dateValue,
        occurred_at: occurredAt,
        amount: buildAmount(row),
        counterparty: buildCounterparty(row),
        description: buildDescription(row),
        user_memo: buildUserMemo(row),
      };
    });
    }, [header, paddedRows, mapping, splitAmountIndices, isShinhanCardImport]);

  const formatCellValue = (cell: unknown, colIndex: number) => {
    if (!header) return String(cell ?? '');
    const label = normalizeText(header[colIndex] ?? '');
    if (
      label.includes(normalizeText('거래일시')) ||
      label.includes(normalizeText('거래일자')) ||
      label.includes(normalizeText('거래시간'))
    ) {
      return formatDateValue(cell);
    }
    return String(cell ?? '');
  };

  useEffect(() => {
    if (!header) return;
    const hasMapping = Object.values(mapping).some((value) => value !== '');
    if (hasMapping) return;
    setMapping(guessMapping(header, INTERNAL_FIELDS, { preferSplitAmount }));
  }, [header, preferSplitAmount, mapping]);

  useEffect(() => {
    if (!detectedMemberName || selectedMemberId) return;
    const normalizedDetected = normalizeNameForMatch(detectedMemberName);
    const matched = members.find((member) => {
      const name =
        member.full_name && member.full_name.trim() ? member.full_name : member.display_name;
      const normalizedName = normalizeNameForMatch(name);
      return (
        normalizedName === normalizedDetected ||
        normalizedName.includes(normalizedDetected) ||
        normalizedDetected.includes(normalizedName)
      );
    });
    if (matched) setSelectedMemberId(String(matched.id));
  }, [detectedMemberName, members, selectedMemberId]);

  useEffect(() => {
    if ((!detectedAccountLast4 && !detectedAccountLast6) || selectedAccountId) return;
    if (accounts.length === 0) return;
    const matched = accounts.find((account) => {
      const last = String(account.account_number_last4 || '');
      if (!last) return false;
      if (detectedAccountLast4 && last === String(detectedAccountLast4)) return true;
      if (detectedAccountLast6 && last === String(detectedAccountLast6)) return true;
      if (detectedAccountLast6 && last === String(detectedAccountLast6).slice(-4)) return true;
      return false;
    });
    if (matched) setSelectedAccountId(String(matched.id));
  }, [detectedAccountLast4, detectedAccountLast6, accounts, selectedAccountId]);

  useEffect(() => {
    if (
      (!detectedAccountLast4 && !detectedAccountLast6) ||
      selectedMemberId ||
      members.length === 0
    )
      return;
    let cancelled = false;

    const findMemberByAccount = async () => {
      for (const member of members) {
        try {
          const res = await api.get(`/household-members/${member.id}/accounts`);
          const list = (res.data ?? []) as AccountOption[];
          const matched = list.find(
            (account) =>
              String(account.account_number_last4 || '') === String(detectedAccountLast4 || '') ||
              String(account.account_number_last4 || '') === String(detectedAccountLast6 || '') ||
              (detectedAccountLast6 &&
                String(account.account_number_last4 || '') ===
                  String(detectedAccountLast6).slice(-4)),
          );
          if (matched) {
            if (!cancelled) {
              setSelectedMemberId(String(member.id));
            }
            return;
          }
        } catch (err) {
          // Ignore per-member failures and continue
        }
      }
    };

    findMemberByAccount();
    return () => {
      cancelled = true;
    };
  }, [detectedAccountLast4, members, selectedMemberId]);

  const mappedImportRows = useMemo(
    () =>
      mappedRows
        .filter((row) => row.occurred_at && typeof row.amount === 'number' && row.amount !== 0)
        .map((row) => ({
          occurred_at: row.occurred_at,
          amount: row.amount as number,
          counterparty: row.counterparty,
          description: row.description,
          user_memo: row.user_memo,
        })),
    [mappedRows],
  );

  const canSubmit =
    !!selectedAccountId &&
    !!mapping.date &&
    !!mapping.amount &&
    mappedImportRows.length > 0 &&
    !importLoading;

  const handleDryRun = async () => {
    setImportError(null);
    setImportInfo(null);
    setDuplicateRows([]);
    setMatchedPreview([]);
    setMatchedCount(null);
    setToInsertCount(null);
    if (!canSubmit) {
      setImportError('필수 매핑과 계좌 선택을 확인해주세요.');
      return;
    }
    try {
      setImportLoading(true);
      const res = await api.post('/transactions/import?dry_run=1', {
        account_id: Number(selectedAccountId),
        member_id: selectedMemberId ? Number(selectedMemberId) : null,
        rows: mappedImportRows,
      });
      const duplicates = res.data?.duplicates ?? [];
      const toInsert = res.data?.to_insert ?? 0;
      const preview = res.data?.matched_preview ?? [];
      const matched = res.data?.matched_count ?? 0;
      setDuplicateRows(duplicates);
      setToInsertCount(toInsert);
      setMatchedPreview(preview);
      setMatchedCount(matched);
      setImportInfo(`중복 ${duplicates.length}건을 제외하고 ${toInsert}건이 등록됩니다.`);
    } catch (err) {
      setImportError('중복 확인에 실패했습니다.');
    } finally {
      setImportLoading(false);
    }
  };

  const handleImport = async () => {
    setImportError(null);
    setImportInfo(null);
    if (!canSubmit) {
      setImportError('필수 매핑과 계좌 선택을 확인해주세요.');
      return;
    }
    try {
      setImportLoading(true);
      const res = await api.post('/transactions/import', {
        account_id: Number(selectedAccountId),
        member_id: selectedMemberId ? Number(selectedMemberId) : null,
        rows: mappedImportRows,
      });
      const duplicates = res.data?.duplicates ?? [];
      const inserted = res.data?.inserted ?? 0;
      const matchedCount = res.data?.matched_count ?? 0;
      setDuplicateRows(duplicates);
      setToInsertCount(null);
      setImportInfo(`등록 ${inserted}건, 중복 제외 ${duplicates.length}건`);
      setImportSummary({
        inserted,
        duplicates: duplicates.length,
        matched_count: matchedCount,
      });
      setShowResultModal(true);
      setResultError(null);
    } catch (err) {
      setImportError('거래내역 등록에 실패했습니다.');
    } finally {
      setImportLoading(false);
    }
  };

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-slate-900">거래내역 업로드</h2>
        <p className="mt-2 text-sm text-slate-500">
          은행 거래내역 파일을 업로드하고 미리보기/컬럼 매핑을 진행합니다.
        </p>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <label className="block">
          <span className="text-sm font-semibold text-slate-700">파일 업로드</span>
          <div className="mt-2 rounded-2xl border border-dashed border-slate-300 bg-gradient-to-br from-slate-50 via-white to-slate-50 px-5 py-7 text-center text-sm text-slate-600">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-white">
              ⤓
            </div>
            <div className="text-sm font-semibold text-slate-700">파일을 선택하세요</div>
            <div className="mt-1 text-xs text-slate-400">CSV, XLS, XLSX 지원</div>
            <input
              type="file"
              accept=".csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={onFileChange}
              className="mt-4 block w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
            />
          </div>
        </label>

        {fileName && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-800">
            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
              업로드됨
            </span>
            <span className="font-medium text-emerald-900">{fileName}</span>
          </div>
        )}
        {error && <div className="mt-3 text-sm text-red-600">{error}</div>}

        {rows.length > 0 && (
          <div className="mt-6 space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-slate-700">가계부 대상 선택</h3>
              <p className="mt-1 text-xs text-slate-500">
                거래내역을 등록할 구성원과 계좌를 선택하세요.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">구성원</span>
                  <select
                    value={selectedMemberId}
                    onChange={(e) => setSelectedMemberId(e.target.value)}
                    className="mt-2 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                  >
                    <option value="">선택 안 함</option>
                    {members.map((member) => {
                      const name =
                        member.full_name && member.full_name.trim()
                          ? member.full_name
                          : member.display_name;
                      return (
                        <option key={member.id} value={member.id}>
                          {name}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">계좌</span>
                  <select
                    value={selectedAccountId}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                    className="mt-2 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                    disabled={!selectedMemberId}
                  >
                    <option value="">선택 안 함</option>
                    {accounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.bank_name} · {account.name} · ****{account.account_number_last4}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {memberError && <div className="mt-3 text-xs text-red-600">{memberError}</div>}
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={hasHeader}
                onChange={(e) => setHasHeader(e.target.checked)}
              />
              첫 줄을 헤더로 사용
            </label>

            <div className="rounded-xl border border-emerald-100 bg-emerald-50/30 p-4">
              <h3 className="text-sm font-semibold text-slate-700">컬럼 매핑</h3>
              <p className="mt-1 text-xs text-slate-500">
                거래내역에 해당하는 컬럼을 선택하세요.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {visibleFields.map((field) => (
                  <label key={field.key} className="block">
                    <span className="text-xs font-semibold text-slate-600">
                      {field.label}
                      {field.required ? ' *' : ''}
                    </span>
                    {field.key === 'amount' && hasSplitAmounts && (
                      <div className="mt-1 text-[11px] text-slate-500">
                        입금/출금 중 값이 있는 쪽을 거래금액으로 사용합니다.
                      </div>
                    )}
                    <select
                      value={mapping[field.key] ?? ''}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="mt-2 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                    >
                      {field.key === 'amount' && hasSplitAmounts && (
                        <option value="__auto_split__">입금/출금 자동</option>
                      )}
                      {field.key === 'amount' && mapping.amount === '__sum_g_h__' && (
                        <option value="__sum_g_h__">신한카드 청구금액(G+H)</option>
                      )}
                      <option value="">선택 안 함</option>
                      {columns.map((col) => (
                        <option key={col.id} value={col.id}>
                          {col.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-sm">
                {header && (
                  <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
                    <tr>
                      {header.map((cell, idx) => (
                        <th key={idx} className="px-3 py-2">
                          {cell || `컬럼 ${idx + 1}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {previewRows.map((row, rowIdx) => (
                    <tr key={rowIdx} className="border-t border-slate-100">
                      {row.map((cell, cellIdx) => (
                        <td key={cellIdx} className="px-3 py-2 text-slate-700">
                          {formatCellValue(cell, cellIdx)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-xs text-slate-500">원본 미리보기는 최대 20행까지 표시됩니다.</div>

            {mappedPreviewRows.length > 0 && (
              <>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-500">
                    매핑 결과 미리보기
                  </div>
                  <table className="min-w-full text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
                      <tr>
                        {UI_FIELDS.map((field) => (
                          <th key={field.key} className="px-3 py-2">
                            {field.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {mappedPreviewRows.map((row, rowIdx) => (
                        <tr key={rowIdx} className="border-t border-slate-100">
                          <td className="px-3 py-2 text-slate-700">{row.date}</td>
                          <td className="px-3 py-2 text-slate-700">
                            {formatSignedNumber(row.amount)}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.balance === '' ? '' : String(row.balance)}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.counterparty}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.description}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.user_memo}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="text-xs text-slate-500">
                  매핑 결과는 최대 20행까지 표시됩니다.
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDryRun}
                disabled={!canSubmit}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {importLoading ? '확인 중...' : '중복 확인'}
              </button>
              {toInsertCount !== null && (
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={!canSubmit}
                  className="rounded-lg border border-emerald-200 bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {importLoading ? '등록 중...' : '확인 후 등록'}
                </button>
              )}
            </div>

            {importError && <div className="text-sm text-red-600">{importError}</div>}
            {importInfo && <div className="text-sm text-emerald-700">{importInfo}</div>}
            {matchedCount !== null && (
              <div className="text-sm text-sky-700">
                자동 매칭 예상 {matchedCount}건
              </div>
            )}

            {duplicateRows.length > 0 && (
              <>
                <div className="overflow-x-auto rounded-xl border border-amber-200 bg-amber-50/50">
                  <div className="flex items-center justify-between border-b border-amber-200/60 bg-amber-100/50 px-3 py-2 text-xs font-semibold text-amber-800">
                    <span>중복 거래내역</span>
                    <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                      {duplicateRows.length}건
                    </span>
                  </div>
                  <table className="min-w-full text-sm">
                    <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
                      <tr>
                        <th className="px-3 py-2">거래일시</th>
                        <th className="px-3 py-2">거래금액</th>
                        <th className="px-3 py-2">보낸/받는분</th>
                        <th className="px-3 py-2">적요</th>
                        <th className="px-3 py-2">사용자 메모</th>
                      </tr>
                    </thead>
                    <tbody>
                      {duplicateRows.slice(0, 20).map((row, rowIdx) => (
                        <tr key={rowIdx} className="border-t border-slate-100">
                          <td className="px-3 py-2 text-slate-700">{row.occurred_at}</td>
                          <td className="px-3 py-2 text-slate-700">
                            {formatSignedNumber(row.amount)}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.counterparty || ''}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.description || ''}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {row.user_memo || ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {duplicateRows.length > 20 && (
                  <div className="text-xs text-amber-700">
                    중복 목록은 최대 20건까지 표시됩니다.
                  </div>
                )}
              </>
            )}
            {matchedPreview.length > 0 && (
              <div className="mt-4 overflow-x-auto rounded-xl border border-sky-200 bg-sky-50/60">
                <div className="flex items-center justify-between border-b border-sky-200/60 bg-sky-100/60 px-3 py-2 text-xs font-semibold text-sky-800">
                  <span>자동 매칭 예상 내역</span>
                  <span className="rounded-full bg-sky-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {matchedCount ?? matchedPreview.length}건
                  </span>
                </div>
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className="px-3 py-2">거래일시</th>
                      <th className="px-3 py-2">거래금액</th>
                      <th className="px-3 py-2">보낸/받는분</th>
                      <th className="px-3 py-2">적요</th>
                      <th className="px-3 py-2">사용자 메모</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matchedPreview.map((row, rowIdx) => (
                      <tr key={rowIdx} className="border-t border-slate-100">
                        <td className="px-3 py-2 text-slate-700">{row.occurred_at}</td>
                        <td className="px-3 py-2 text-slate-700">
                          {formatSignedNumber(row.amount)}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {row.counterparty || ''}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {row.description || ''}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {row.user_memo || ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {matchedCount !== null && matchedCount > matchedPreview.length && (
                  <div className="px-3 py-2 text-xs text-sky-700">
                    자동 매칭 내역은 최대 20건까지 표시됩니다.
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {showResultModal && importSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">등록 완료</h3>
                <p className="mt-1 text-sm text-slate-500">
                  거래내역이 정상적으로 처리되었습니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowResultModal(false)}
                className="rounded-full px-2 text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
                <div className="text-xs font-semibold text-emerald-700">등록</div>
                <div className="mt-1 text-2xl font-bold text-emerald-800">
                  {importSummary.inserted}건
                </div>
              </div>
              <div className="rounded-xl border border-amber-100 bg-amber-50/70 p-4">
                <div className="text-xs font-semibold text-amber-700">중복 제외</div>
                <div className="mt-1 text-2xl font-bold text-amber-800">
                  {importSummary.duplicates}건
                </div>
              </div>
              <div className="rounded-xl border border-sky-100 bg-sky-50/70 p-4 sm:col-span-2">
                <div className="text-xs font-semibold text-sky-700">자동 매칭</div>
                <div className="mt-1 text-2xl font-bold text-sky-800">
                  {importSummary.matched_count ?? 0}건
                </div>
                <div className="mt-1 text-xs text-sky-600">
                  고정비 조건으로 자동 분류된 내역입니다.
                </div>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleContinueUpload}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
              >
                계속 업로드
              </button>
              <button
                type="button"
                onClick={handleViewAssets}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
              >
                거래내역 확인
              </button>
            </div>
            {resultError && (
              <div className="mt-3 text-xs text-amber-700">{resultError}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
