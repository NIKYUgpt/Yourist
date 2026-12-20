import type {
  ArticleOut,
  DialogOut,
  IdentityRequiredDetail,
  PendingQuestionPayload,
  PeriodOut,
  PersonResolution,
  QuestionOut,
} from '../types/api';
import { ApiError } from './client';
import { todayIsoDate } from '../utils/date';
import { toCodePoints } from '../utils/unicode';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const DEMO_SHA256 =
  '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';

export const MOCK_ARTICLES: Record<string, { article: ArticleOut; history: PeriodOut[] }> = {
  '80': {
    article: {
      key: '80',
      heading: 'Статья 80. Расторжение трудового договора по инициативе работника (по собственному желанию)',
      title: 'ТК РФ, ст. 80',
      path: ['Часть третья', 'Раздел III. Трудовой договор', 'Глава 13. Прекращение трудового договора'],
      is_repealed: false,
      redaction: { valid_from: '2024-09-01', valid_to: null, status: 'parsed' },
      text_valid_from: '2024-09-01',
      text_valid_to: null,
      notes: ['В ред. Федерального закона от 30.06.2006 № 90-ФЗ'],
      text: 'Работник имеет право расторгнуть трудовой договор, предупредив об этом работодателя в письменной форме не позднее чем за две недели, если иной срок не установлен настоящим Кодексом или иным федеральным законом. Течение указанного срока начинается на следующий день после получения работодателем заявления работника об увольнении.\n\nПо соглашению между работником и работодателем трудовой договор может быть расторгнут и до истечения срока предупреждения об увольнении.\n\nДо истечения срока предупреждения об увольнении работник имеет право в любое время отозвать свое заявление. Увольнение в этом случае не производится, если на его место не приглашен в письменной форме другой работник, которому в соответствии с настоящим Кодексом и иными федеральными законами не может быть отказано в заключении трудового договора.',
      fragments: [
        {
          ref: [['часть', '1']],
          text: 'Работник имеет право расторгнуть трудовой договор, предупредив об этом работодателя в письменной форме не позднее чем за две недели, если иной срок не установлен настоящим Кодексом или иным федеральным законом. Течение указанного срока начинается на следующий день после получения работодателем заявления работника об увольнении.',
        },
        {
          ref: [['часть', '2']],
          text: 'По соглашению между работником и работодателем трудовой договор может быть расторгнут и до истечения срока предупреждения об увольнении.',
        },
        {
          ref: [['часть', '4']],
          text: 'До истечения срока предупреждения об увольнении работник имеет право в любое время отозвать свое заявление. Увольнение в этом случае не производится, если на его место не приглашен в письменной форме другой работник...',
        },
      ],
    },
    history: [
      { valid_from: '2024-09-01', valid_to: null, present: true, heading: 'Статья 80 ТК РФ', is_repealed: false, version_id: 3 },
      { valid_from: '2022-07-14', valid_to: '2024-08-31', present: true, heading: 'Статья 80 ТК РФ', is_repealed: false, version_id: 2 },
    ],
  },
  '81': {
    article: {
      key: '81',
      heading: 'Статья 81. Расторжение трудового договора по инициативе работодателя',
      title: 'ТК РФ, ст. 81',
      path: ['Часть третья', 'Раздел III. Трудовой договор', 'Глава 13. Прекращение трудового договора'],
      is_repealed: false,
      redaction: { valid_from: '2026-03-01', valid_to: null, status: 'parsed' },
      text_valid_from: '2026-03-01',
      text_valid_to: null,
      notes: ['В ред. Федеральных законов от 30.06.2006 № 90-ФЗ, от 29.05.2024 № 114-ФЗ'],
      text: 'Трудовой договор может быть расторгнут работодателем в случаях:\n1) ликвидации организации либо прекращения деятельности индивидуальным предпринимателем;\n2) сокращения численности или штата работников организации, индивидуального предпринимателя;\n6) однократного грубого нарушения работником трудовых обязанностей: а) прогула, то есть отсутствия на рабочем месте без уважительных причин в течение всего рабочего дня (смены), независимо от его (ее) продолжительности, а также в случае отсутствия на рабочем месте без уважительных причин более четырех часов подряд в течение рабочего дня (смены).\n\nНе допускается увольнение работника по инициативе работодателя (за исключением случая ликвидации организации) в период его временной нетрудоспособности и в период пребывания в отпуске.',
      fragments: [
        {
          ref: [['часть', '1'], ['пункт', '2']],
          text: 'сокращения численности или штата работников организации, индивидуального предпринимателя;',
        },
        {
          ref: [['часть', '1'], ['пункт', '6'], ['подпункт', 'а']],
          text: 'прогула, то есть отсутствия на рабочем месте без уважительных причин в течение всего рабочего дня (смены)... а также более четырех часов подряд в течение рабочего дня (смены);',
        },
        {
          ref: [['часть', '6']],
          text: 'Не допускается увольнение работника по инициативе работодателя (за исключением случая ликвидации организации либо прекращения деятельности ИП) в период его временной нетрудоспособности и в период пребывания в отпуске.',
        },
      ],
    },
    history: [
      { valid_from: '2026-03-01', valid_to: null, present: true, heading: 'Статья 81 ТК РФ (действующая)', is_repealed: false, version_id: 5 },
      { valid_from: '2024-06-09', valid_to: '2026-02-28', present: true, heading: 'Статья 81 ТК РФ', is_repealed: false, version_id: 4 },
      { valid_from: '2022-07-14', valid_to: '2024-06-08', present: true, heading: 'Статья 81 ТК РФ', is_repealed: false, version_id: 3 },
    ],
  },
  '192': {
    article: {
      key: '192',
      heading: 'Статья 192. Дисциплинарные взыскания',
      title: 'ТК РФ, ст. 192',
      path: ['Часть третья', 'Раздел VIII. Трудовой распорядок. Дисциплина труда', 'Глава 30. Дисциплина труда'],
      is_repealed: false,
      redaction: { valid_from: '2024-09-01', valid_to: null, status: 'parsed' },
      text_valid_from: '2024-09-01',
      text_valid_to: null,
      notes: ['Закрытый перечень дисциплинарных взысканий — денежные штрафы запрещены'],
      text: 'За совершение дисциплинарного проступка, то есть неисполнение или ненадлежащее исполнение работником по его вине возложенных на него трудовых обязанностей, работодатель имеет право применить следующие дисциплинарные взыскания:\n1) замечание;\n2) выговор;\n3) увольнение по соответствующим основаниям.\n\nНе допускается применение дисциплинарных взысканий, не предусмотренных федеральными законами, уставами и положениями о дисциплине.',
      fragments: [
        {
          ref: [['часть', '1']],
          text: 'За совершение дисциплинарного проступка работодатель имеет право применить: 1) замечание; 2) выговор; 3) увольнение по соответствующим основаниям.',
        },
        {
          ref: [['часть', '4']],
          text: 'Не допускается применение дисциплинарных взысканий, не предусмотренных федеральными законами, уставами и положениями о дисциплине.',
        },
      ],
    },
    history: [
      { valid_from: '2022-07-14', valid_to: null, present: true, heading: 'Статья 192 ТК РФ', is_repealed: false, version_id: 1 },
    ],
  },
  '193': {
    article: {
      key: '193',
      heading: 'Статья 193. Порядок применения дисциплинарных взысканий',
      title: 'ТК РФ, ст. 193',
      path: ['Часть третья', 'Раздел VIII. Трудовой распорядок. Дисциплина труда', 'Глава 30. Дисциплина труда'],
      is_repealed: false,
      redaction: { valid_from: '2024-09-01', valid_to: null, status: 'parsed' },
      text_valid_from: '2024-09-01',
      text_valid_to: null,
      notes: ['Обязательно письменное объяснение за 2 рабочих дня'],
      text: 'До применения дисциплинарного взыскания работодатель должен затребовать от работника письменное объяснение. Если по истечении двух рабочих дней указанное объяснение работником не предоставлено, то составляется соответствующий акт.\n\nДисциплинарное взыскание применяется не позднее одного месяца со дня обнаружения проступка, не считая времени болезни работника, пребывания его в отпуске.',
      fragments: [
        {
          ref: [['часть', '1']],
          text: 'До применения дисциплинарного взыскания работодатель должен затребовать от работника письменное объяснение. Если по истечении двух рабочих дней указанное объяснение не предоставлено, составляется акт.',
        },
        {
          ref: [['часть', '3']],
          text: 'Дисциплинарное взыскание применяется не позднее одного месяца со дня обнаружения проступка, не считая времени болезни работника и пребывания в отпуске.',
        },
      ],
    },
    history: [
      { valid_from: '2022-07-14', valid_to: null, present: true, heading: 'Статья 193 ТК РФ', is_repealed: false, version_id: 1 },
    ],
  },
  '140': {
    article: {
      key: '140',
      heading: 'Статья 140. Сроки расчета при увольнении',
      title: 'ТК РФ, ст. 140',
      path: ['Часть третья', 'Раздел VI. Оплата и нормирование труда', 'Глава 21. Заработная плата'],
      is_repealed: false,
      redaction: { valid_from: '2024-09-01', valid_to: null, status: 'parsed' },
      text_valid_from: '2024-09-01',
      text_valid_to: null,
      notes: [],
      text: 'При прекращении трудового договора выплата всех сумм, причитающихся работнику от работодателя, производится в день увольнения работника. Если работник в день увольнения не работал, то соответствующие суммы должны быть выплачены не позднее следующего дня после предъявления уволенным работником требования о расчете.',
      fragments: [
        {
          ref: [['часть', '1']],
          text: 'При прекращении трудового договора выплата всех сумм, причитающихся работнику от работодателя, производится в день увольнения работника.',
        },
      ],
    },
    history: [
      { valid_from: '2022-07-14', valid_to: null, present: true, heading: 'Статья 140 ТК РФ', is_repealed: false, version_id: 1 },
    ],
  },
};

export function createInitialMockDialogs(): {
  dialogs: DialogOut[];
  messagesByDialog: Record<string, QuestionOut[]>;
} {
  const now = Date.now();
  const expires = new Date(now + 22 * 3_600_000).toISOString();
  const created = new Date(now - 2 * 3_600_000).toISOString();
  const today = todayIsoDate();

  const d1: DialogOut = {
    id: 'demo-dialog-1',
    on_date: today,
    created_at: created,
    updated_at: created,
    expires_at: expires,
    preview: 'Штраф за опоздание на 15 минут',
  };

  const q1: QuestionOut = {
    id: 'demo-q-1',
    dialog_id: d1.id,
    turn_no: 1,
    created_at: created,
    on_date: today,
    source: 'text',
    text: 'В ООО «Вектор» начальник Петров И.С. хочет удержать 5000 ₽ из зарплаты за опоздание на 15 минут. Законно ли это?',
    status: 'answered',
    pii: { ФИО: 1, ОРГАНИЗАЦИЯ: 1 },
    answer: {
      text: 'Нет, денежный штраф и произвольное удержание из зарплаты за опоздание незаконны.\n\n1. Закрытый перечень взысканий [1]: по ч. 1 и ч. 4 ст. 192 ТК РФ за дисциплинарный проступок работодатель вправе применить только замечание, выговор или увольнение по соответствующим основаниям. Денежные штрафы Трудовым кодексом не предусмотрены и прямо запрещены.\n\n2. Обязательная процедура [2]: даже для законного замечания или выговора работодатель обязан сначала запросить у вас письменное объяснение и дать на него 2 рабочих дня (ч. 1 ст. 193 ТК РФ).\n\nИсключение касается только переменной части (премии), если её снижение прямо предусмотрено Положением о премировании и не нарушает ч. 3 ст. 135 ТК РФ.',
      verdict: 'passed',
      attempt: 1,
      markers: [1, 2],
      citations: [
        {
          text: 'ч. 1 ст. 192 ТК РФ',
          act: 'ТК РФ',
          key: '192',
          part: '1',
          point: null,
          subpoint: null,
          status: 'ok',
          severity: 'ok',
          message: 'Подтверждено в действующей редакции ТК РФ',
          sources: [1],
          changes_on: [],
        },
        {
          text: 'ч. 1 ст. 193 ТК РФ',
          act: 'ТК РФ',
          key: '193',
          part: '1',
          point: null,
          subpoint: null,
          status: 'ok',
          severity: 'ok',
          message: 'Подтверждено в действующей редакции ТК РФ',
          sources: [2],
          changes_on: [],
        },
      ],
      issues: [],
      verification: {
        verdict: 'supported',
        issues: [],
        missing: '',
        provider: 'yandex',
        model: 'deepseek-v4-flash',
        latency_ms: 4200,
        error: null,
      },
      sources: [
        {
          n: 1,
          act: 'ТК РФ',
          key: '192',
          heading: 'Статья 192. Дисциплинарные взыскания',
          title: 'ТК РФ · ст. 192, ч. 1, 4',
          refs: [[['часть', '1']], [['часть', '4']]],
          text: MOCK_ARTICLES['192'].article.text,
          valid_from: '2024-09-01',
        },
        {
          n: 2,
          act: 'ТК РФ',
          key: '193',
          heading: 'Статья 193. Порядок применения дисциплинарных взысканий',
          title: 'ТК РФ · ст. 193, ч. 1',
          refs: [[['часть', '1']]],
          text: MOCK_ARTICLES['193'].article.text,
          valid_from: '2024-09-01',
        },
      ],
      provider: 'ollama',
      model: 'yandexgpt-5-lite:8b',
      latency_ms: 6850,
    },
  };

  return {
    dialogs: [d1],
    messagesByDialog: { [d1.id]: [q1] },
  };
}

/**
 * Ищет повторяющиеся фамилии/имена в тексте (например «Иванов ... Иванов» или «Дима ... Дмитрий»),
 * чтобы в демо-режиме честно воспроизводить контракт 409 person_identity_required с точными Unicode code points.
 */
function detectMockIdentityConflict(text: string): IdentityRequiredDetail | null {
  const cps = toCodePoints(text);
  const regex = /(Иванов[а-я]*|Петров[а-я]*|Сидоров[а-я]*|Дмитр[а-я]+|Дим[а-я]+)/gi;
  const matches: Array<{ word: string; start: number; end: number }> = [];

  // Преобразуем UTF-16 индексы RegExp в Python Unicode code points
  const utf16ToCp = (utf16Idx: number) => toCodePoints(text.slice(0, utf16Idx)).length;

  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const start = utf16ToCp(m.index);
    const end = utf16ToCp(m.index + m[0].length);
    if (end <= cps.length) {
      matches.push({ word: m[0], start, end });
    }
  }

  if (matches.length < 2) return null;

  const first = matches[0];
  const second = matches[1];
  const maskedText =
    cps.slice(0, first.start).join('') +
    '[ФИО_1]' +
    cps.slice(first.end, second.start).join('') +
    '[ФИО_2]' +
    cps.slice(second.end).join('');

  return {
    code: 'person_identity_required',
    message:
      'В вопросе несколько похожих упоминаний имени. Уточните, это один человек или разные участники, чтобы ИИ не перепутал роли.',
    text_sha256: DEMO_SHA256,
    masked_text: maskedText,
    groups: [
      {
        reason:
          first.word.toLowerCase().slice(0, 3) === second.word.toLowerCase().slice(0, 3) &&
          first.word.toLowerCase() !== second.word.toLowerCase()
            ? 'name_variant'
            : 'repeated_name',
        mentions: [
          { start: first.start, end: first.end, text: first.word, placeholder: '[ФИО_1]' },
          { start: second.start, end: second.end, text: second.word, placeholder: '[ФИО_2]' },
        ],
        candidates: [],
      },
    ],
  };
}

export async function runMockAsk(
  payload: PendingQuestionPayload,
  turnNo: number,
  resolution?: PersonResolution,
): Promise<QuestionOut> {
  await delay(1400);

  const effectiveText =
    payload.kind === 'voice'
      ? 'Меня пытаются уволить за прогул пока я на больничном, законно ли это и когда должны выплатить расчёт?'
      : payload.kind === 'photo'
        ? payload.text?.trim()
          ? `${payload.text.trim()}\n\n[Распознано с фото документа]: Приказ № 42-к от 05.12.2026 об увольнении по пп. «а» п. 6 ч. 1 ст. 81 ТК РФ (прогул 03.12.2026) без акта о затребовании объяснений.`
          : '[Распознано с фото документа]: Приказ № 42-к от 05.12.2026 об увольнении за прогул (пп. «а» п. 6 ч. 1 ст. 81 ТК РФ). Подпись об ознакомлении отсутствует.'
        : payload.text;

  // Если текст содержит повторяющиеся имена и ещё нет person_resolution — честно отдаём 409!
  if (payload.kind === 'text' && !resolution) {
    const conflict = detectMockIdentityConflict(effectiveText);
    if (conflict) {
      throw new ApiError(409, conflict);
    }
  }

  const onDate = payload.date || todayIsoDate();
  const isPhoto = payload.kind === 'photo';
  const isDismissalOrSick =
    isPhoto ||
    payload.kind === 'voice' ||
    /увол|больнич|прогул|приказ|сокращ|расч[её]т/i.test(effectiveText);

  const uniqueParticipants = resolution
    ? new Set(resolution.bindings.map((b) => b.participant)).size
    : 0;

  if (isDismissalOrSick) {
    const identityNote = resolution
      ? uniqueParticipants === 1
        ? 'С учётом вашего уточнения (оба упоминания относятся к одному участнику):\n\n'
        : `С учётом вашего уточнения (разделено на ${uniqueParticipants} разных участников):\n\n`
      : '';

    return {
      id: `demo-q-${Date.now()}`,
      dialog_id: payload.dialog_id,
      turn_no: turnNo,
      created_at: new Date().toISOString(),
      on_date: onDate,
      source: payload.kind,
      text: effectiveText,
      status: 'answered',
      pii: isPhoto
        ? { ФИО: 2, ОРГАНИЗАЦИЯ: 1, ДАТА_РОЖДЕНИЯ: 1 }
        : resolution
          ? { ФИО: uniqueParticipants }
          : { ФИО: 1 },
      answer: {
        text: `${identityNote}Увольнение по инициативе работодателя при таких обстоятельствах содержит серьёзные нарушения ТК РФ:\n\n1. Запрет на увольнение во время больничного или отпуска [1]: согласно ч. 6 ст. 81 ТК РФ, работодатель не вправе уволить работника по своей инициативе (в том числе за прогул по пп. «а» п. 6 ч. 1 ст. 81 ТК РФ) в период временной нетрудоспособности. Единственное исключение — ликвидация организации.\n\n2. Нарушение порядка взыскания [2]: по ч. 1 ст. 193 ТК РФ до издания приказа об увольнении за прогул работодатель обязан письменно затребовать объяснение и выждать 2 рабочих дня. Отсутствие этого шага делает приказ незаконным.\n\n3. Срок окончательного расчёта [3]: согласно ст. 140 ТК РФ все причитающиеся суммы должны быть выплачены в день увольнения.`,
        verdict: isPhoto ? 'warnings' : 'passed',
        attempt: 1,
        markers: [1, 2, 3],
        citations: [
          {
            text: 'ч. 6 ст. 81 ТК РФ',
            act: 'ТК РФ',
            key: '81',
            part: '6',
            point: null,
            subpoint: null,
            status: 'ok',
            severity: 'ok',
            message: 'Подтверждено в редакции ТК РФ',
            sources: [1],
            changes_on: ['2027-03-01'],
          },
          {
            text: 'ч. 1 ст. 193 ТК РФ',
            act: 'ТК РФ',
            key: '193',
            part: '1',
            point: null,
            subpoint: null,
            status: 'ok',
            severity: 'ok',
            message: 'Подтверждено в редакции ТК РФ',
            sources: [2],
            changes_on: [],
          },
          {
            text: 'ст. 140 ТК РФ',
            act: 'ТК РФ',
            key: '140',
            part: null,
            point: null,
            subpoint: null,
            status: 'ok',
            severity: 'ok',
            message: 'Подтверждено в редакции ТК РФ',
            sources: [3],
            changes_on: [],
          },
        ],
        issues: isPhoto
          ? [
              {
                severity: 'warning',
                code: 'ocr_partial',
                message: 'Проверьте дату на скане приказа: текст распознан с фото документа.',
              },
            ]
          : [],
        verification: {
          verdict: isPhoto ? 'partially' : 'supported',
          issues: isPhoto
            ? [
                {
                  severity: 'warning',
                  message: 'Необходимо убедиться, что лист нетрудоспособности был открыт до даты приказа.',
                },
              ]
            : [],
          missing: isPhoto ? 'Срок обжалования увольнения в суд — 1 месяц (ст. 392 ТК РФ).' : '',
          provider: 'yandex',
          model: 'deepseek-v4-flash',
          latency_ms: 4910,
          error: null,
        },
        sources: [
          {
            n: 1,
            act: 'ТК РФ',
            key: '81',
            heading: MOCK_ARTICLES['81'].article.heading,
            title: 'ТК РФ · ст. 81, пп. «а» п. 6 ч. 1, ч. 6',
            refs: [[['часть', '6']]],
            text: MOCK_ARTICLES['81'].article.text,
            valid_from: '2026-03-01',
          },
          {
            n: 2,
            act: 'ТК РФ',
            key: '193',
            heading: MOCK_ARTICLES['193'].article.heading,
            title: 'ТК РФ · ст. 193, ч. 1',
            refs: [[['часть', '1']]],
            text: MOCK_ARTICLES['193'].article.text,
            valid_from: '2024-09-01',
          },
          {
            n: 3,
            act: 'ТК РФ',
            key: '140',
            heading: MOCK_ARTICLES['140'].article.heading,
            title: 'ТК РФ · ст. 140',
            refs: [[['часть', '1']]],
            text: MOCK_ARTICLES['140'].article.text,
            valid_from: '2024-09-01',
          },
        ],
        provider: 'ollama',
        model: 'yandexgpt-5-lite:8b',
        latency_ms: 8120,
      },
    };
  }

  // По умолчанию: увольнение по собственному желанию (ст. 80 + ст. 140 ТК РФ)
  return {
    id: `demo-q-${Date.now()}`,
    dialog_id: payload.dialog_id,
    turn_no: turnNo,
    created_at: new Date().toISOString(),
    on_date: onDate,
    source: payload.kind,
    text: effectiveText,
    status: 'answered',
    pii: resolution ? { ФИО: uniqueParticipants } : {},
    answer: {
      text: `По действующей на ${onDate} редакции Трудового кодекса РФ:\n\n1. Срок предупреждения [1]: согласно ч. 1 ст. 80 ТК РФ, работник предупреждает работодателя в письменной форме не позднее чем за 2 недели. Отсчёт идёт со следующего дня после получения заявления.\n\n2. Право отозвать заявление [1]: по ч. 4 ст. 80 ТК РФ до истечения срока вы вправе отозвать заявление, если на ваше место письменно не приглашён другой работник с гарантией трудоустройства.\n\n3. Окончательный расчёт [2]: по ст. 140 ТК РФ все суммы выплачиваются в день увольнения.`,
      verdict: 'passed',
      attempt: 1,
      markers: [1, 2],
      citations: [
        {
          text: 'ч. 1 ст. 80 ТК РФ',
          act: 'ТК РФ',
          key: '80',
          part: '1',
          point: null,
          subpoint: null,
          status: 'ok',
          severity: 'ok',
          message: 'Подтверждено в корпусе ТК РФ',
          sources: [1],
          changes_on: [],
        },
        {
          text: 'ст. 140 ТК РФ',
          act: 'ТК РФ',
          key: '140',
          part: null,
          point: null,
          subpoint: null,
          status: 'ok',
          severity: 'ok',
          message: 'Подтверждено в корпусе ТК РФ',
          sources: [2],
          changes_on: [],
        },
      ],
      issues: [],
      verification: {
        verdict: 'supported',
        issues: [],
        missing: '',
        provider: 'yandex',
        model: 'deepseek-v4-flash',
        latency_ms: 3850,
        error: null,
      },
      sources: [
        {
          n: 1,
          act: 'ТК РФ',
          key: '80',
          heading: MOCK_ARTICLES['80'].article.heading,
          title: 'ТК РФ · ст. 80, ч. 1, 4',
          refs: [[['часть', '1']], [['часть', '4']]],
          text: MOCK_ARTICLES['80'].article.text,
          valid_from: '2024-09-01',
        },
        {
          n: 2,
          act: 'ТК РФ',
          key: '140',
          heading: MOCK_ARTICLES['140'].article.heading,
          title: 'ТК РФ · ст. 140',
          refs: [[['часть', '1']]],
          text: MOCK_ARTICLES['140'].article.text,
          valid_from: '2024-09-01',
        },
      ],
      provider: 'ollama',
      model: 'yandexgpt-5-lite:8b',
      latency_ms: 5400,
    },
  };
}
