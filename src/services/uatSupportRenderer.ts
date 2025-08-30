/********************************************************************
 * File: src/services/uatSupportRenderer.ts
 * Sortie : DOCX “Support de validation UAT”
 ********************************************************************/
import fs from "fs";
import os from "os";
import path from "path";
import sizeOf from "image-size";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  PageNumber,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  ImageRun,
} from "docx";
import { UatSupportInput, ProducedDoc, UatScenario, UatStep } from "../types/uatSupport";

/* ---------- utils ---------- */
type Block = Paragraph | Table;

/** Espacement (twips). Ajustez ici pour aérer/réduire entre les cas. */
const GAP_AFTER_TEST = 240; // ~12pt

/** Largeurs de colonnes (en %) pour les tableaux de scénarios (9 colonnes).
 *  Les 8 premières colonnes sont explicites, "Commentaires" reste auto. */
const SCEN_COLS_PCT = [8, 12, 30, 28, 6, 6, 5, 5, 0] as const;

const HSPACE = (before = 0, after = 0) =>
  new Paragraph({ text: "", spacing: { before, after } });

const bold = (t: string) => new TextRun({ text: t, bold: true });
const italic = (t: string, color?: string) =>
  new TextRun({ text: t, italics: true, color });

function h1(text: string) {
  return new Paragraph({
    text,
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 120, after: 160 },
    keepNext: true,
  });
}
function h2(text: string) {
  return new Paragraph({
    text,
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 120, after: 60 },
  });
}

function tableHeaderCell(text: string, widthPct?: number) {
  return new TableCell({
    children: [new Paragraph({ children: [bold(text)] })],
    shading: { fill: "E6E6E6" },
    width: widthPct && widthPct > 0 ? { size: widthPct, type: WidthType.PERCENTAGE } : undefined,
  });
}

/** simpleTable (texte simple) */
function simpleTable(rows: string[][], widthsPct?: number[]) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: "C8C8C8" },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: "C8C8C8" },
      left: { style: BorderStyle.SINGLE, size: 4, color: "C8C8C8" },
      right: { style: BorderStyle.SINGLE, size: 4, color: "C8C8C8" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: "DDDDDD" },
      insideVertical: { style: BorderStyle.SINGLE, size: 2, color: "DDDDDD" },
    },
    rows: rows.map((cols, rIdx) =>
      new TableRow({
        cantSplit: true,
        tableHeader: rIdx === 0,
        children: cols.map((c, i) =>
          rIdx === 0
            ? tableHeaderCell(c, widthsPct?.[i])
            : new TableCell({
                children: [new Paragraph({ text: c || "" })],
                width:
                  widthsPct && widthsPct[i]
                    ? { size: widthsPct[i], type: WidthType.PERCENTAGE }
                    : undefined,
              })
        ),
      })
    ),
  });
}

/** styledTable (lignes/cellules avancées) */
function styledTable(rows: TableRow): Table;
function styledTable(rows: TableRow[]): Table;
function styledTable(rows: TableRow | TableRow[]) {
  const arr = Array.isArray(rows) ? rows : [rows];
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: "C8C8C8" },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: "C8C8C8" },
      left: { style: BorderStyle.SINGLE, size: 4, color: "C8C8C8" },
      right: { style: BorderStyle.SINGLE, size: 4, color: "C8C8C8" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: "DDDDDD" },
      insideVertical: { style: BorderStyle.SINGLE, size: 2, color: "DDDDDD" },
    },
    rows: arr,
  });
}

/* Génère la spec de largeur pour une cellule donnée */
const widthSpec = (i: number) =>
  SCEN_COLS_PCT[i] > 0 ? { size: SCEN_COLS_PCT[i], type: WidthType.PERCENTAGE } : undefined;

/* ---------- tableau d'identité (début de doc) ---------- */
function identityTable(usId: string, featureName: string) {
  return simpleTable(
    [
      ["Type de document", "Support de validation UAT"],
      ["Organisation", ""],
      ["User Story", `#${usId} – ${featureName}`],
      ["Public cible", "Utilisateurs métier, Product Owner, QA, Release Manager, IT Ops"],
      ["Langue", "Français"],
      ["Facilitateur", "À compléter"],
      ["Date – Lieu – Durée", "À compléter"],
      ["Version du build testé", "À compléter"],
    ],
    [35, 65]
  );
}

/* ---------- agenda ---------- */
function computeAgendaDurations(scenarios: UatScenario[]) {
  const n = Math.max(1, (scenarios || []).length);
  const totalSteps = (scenarios || []).reduce((acc, s) => acc + (s?.steps?.length || 0), 0);
  const avgSteps = totalSteps / n || 1;

  const perMin = Math.max(5, Math.min(12, Math.round(avgSteps * 2)));
  const perMax = perMin + 2;

  const execMin = n * perMin;
  const execMax = n * perMax;

  const triage = Math.max(15, Math.min(30, 10 + n * 2));

  return {
    ouverture: "10 min",
    revue: "5 min",
    execution: `${execMin}–${execMax} min`,
    triage: `${triage} min`,
    evidences: "10 min",
    decision: "15 min",
  };
}

/* ---------- contexte ---------- */
function contextePerimetre(usId: string, featureName: string, description: string, rulesVerbatim: string[]) {
  return [
    h1("2. Contexte et périmètre"),
    new Paragraph(`Story: [${usId}], [${featureName}]`),
    HSPACE(0, 40),
    new Paragraph({ children: [bold("Description : "), new TextRun({ text: description || "" })] }),
    HSPACE(0, 40),
    new Paragraph({ children: [bold("Hypothèses : ")] }),
    new Paragraph("À compléter"),
    new Paragraph({ children: [bold("Impacts (processus / systèmes) : ")] }),
    new Paragraph("À compléter"),
    new Paragraph({ children: [bold("Hors périmètre : ")] }),
    new Paragraph("À compléter"),
    new Paragraph({ spacing: { before: 120, after: 60 }, children: [bold("Règles métier clés :")] }),
    ...(rulesVerbatim.length
      ? rulesVerbatim.map((r) => new Paragraph({ text: r, bullet: { level: 0 } }))
      : [new Paragraph({ text: "(Aucune règle fournie)", bullet: { level: 0 } })]),
  ];
}

/* ---------- helpers captures / exemples ---------- */
function resolveScreenshotPath(token: string): string | null {
  if (!token) return null;
  const t = token.trim();
  const candidates = [
    path.join(os.tmpdir(), "captures", `${t.toLowerCase()}.png`),
    path.join("/tmp/captures", `${t.toLowerCase()}.png`),
    path.join(os.tmpdir(), "captures", `${t}.png`),
    path.join("/tmp/captures", `${t}.png`),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

function examplesBlockForScenario(_idx: number, s: UatScenario): Paragraph[] {
  const items: Array<{ stepIdx: number; title: string; file: string }> = [];
  (s.steps || []).forEach((st, i) => {
    const tok = (st as any)?.capture || "";
    if (!tok) return;
    const p = resolveScreenshotPath(String(tok));
    if (p) items.push({ stepIdx: i + 1, title: st.text || "", file: p });
  });
  if (!items.length) return [];

  const out: Paragraph[] = [];
  out.push(
    new Paragraph({
      spacing: { before: 80, after: 20 },
      children: [italic("Images issues du référentiel (TFS).", "808080")],
    })
  );

  for (const it of items) {
    out.push(
      new Paragraph({
        spacing: { before: 40, after: 20 },
        children: [
          new TextRun({ text: `Étape ${it.stepIdx} : `, bold: true }),
          new TextRun({ text: it.title || "" }),
        ],
        keepNext: true,
      })
    );
    try {
      const fileBuf: Buffer = fs.readFileSync(it.file);
      const dim = sizeOf(fileBuf) as { width?: number; height?: number };
      const maxW = 520;
      const srcW = dim?.width ?? maxW;
      const srcH = dim?.height ?? 280;
      const r = Math.min(1, maxW / srcW);
      const w = Math.round(srcW * r);
      const h = Math.round(srcH * r);
      const u8 = new Uint8Array(fileBuf.buffer, fileBuf.byteOffset, fileBuf.byteLength);

      out.push(
        new Paragraph({
          children: [new ImageRun({ data: u8, transformation: { width: w, height: h } })],
          spacing: { after: 40 },
        })
      );
    } catch {}
  }

  return out;
}

/* ---------- scénarios (tabulaire 8.x) ---------- */
type AnnexEntry = { idx: number; id?: string; title: string };

function renderScenarioTable(idx: number, s: UatScenario): Block[] {
  const blocks: Block[] = [];
  const isTfs = String(s.id || "").toUpperCase().startsWith("TFS-");

  const headerCols = isTfs
    ? ["ID", "Pré‑conditions", "Étapes", "Résultat attendu", "Priorité", "Évidences", "Statut - OK/KO", "Défaut lié", "Commentaires"]
    : ["ID", "Pré‑conditions", "Objectif / Étapes", "Résultat attendu", "Priorité", "Évidences", "Statut - OK/KO", "Défaut lié", "Commentaires"];

  const header = new Paragraph({
    children: [bold(`8.${idx} ${s.title}`)],
    spacing: { before: 200, after: 80 },
    keepNext: true,
  });
  blocks.push(header);

  const rows: TableRow[] = [];

  // entête
  rows.push(
    new TableRow({
      tableHeader: true,
      children: headerCols.map((c, i) => tableHeaderCell(c, SCEN_COLS_PCT[i] || undefined)),
      cantSplit: true,
    })
  );

  // zébrage via compteur de lignes de données
  let dataRowIndex = 0;
  const shadeForNextRow = () => {
    dataRowIndex += 1;
    return dataRowIndex % 2 === 0;
  };

  if (isTfs && (s.steps || []).length > 0) {
    const steps = s.steps || [];
    steps.forEach((st, i) => {
      const isFirst = i === 0;
      const shade = shadeForNextRow();

      rows.push(
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              verticalMerge: isFirst ? "restart" : "continue",
              children: [new Paragraph({ text: isFirst ? (s.id || "") : "" })],
              width: widthSpec(0),
              shading: shade ? { fill: "F9F9F9" } : undefined,
            }),
            new TableCell({
              children: [new Paragraph({ text: isFirst ? "" : "" })],
              width: widthSpec(1),
              shading: shade ? { fill: "F9F9F9" } : undefined,
            }),
            new TableCell({
              children: [new Paragraph({ text: `Étape ${i + 1}. ${st.text || ""}` })],
              width: widthSpec(2),
              shading: shade ? { fill: "F9F9F9" } : undefined,
            }),
            new TableCell({
              children: [new Paragraph({ text: (st.expected || "") })],
              width: widthSpec(3),
              shading: shade ? { fill: "F9F9F9" } : undefined,
            }),
            new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(4), shading: shade ? { fill: "F9F9F9" } : undefined }),
            new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(5), shading: shade ? { fill: "F9F9F9" } : undefined }),
            new TableCell({ children: [new Paragraph({ text: "Non exécuté" })], width: widthSpec(6), shading: shade ? { fill: "F9F9F9" } : undefined }),
            new TableCell({ children: [new Paragraph({ text: "-" })], width: widthSpec(7), shading: shade ? { fill: "F9F9F9" } : undefined }),
            new TableCell({ children: [new Paragraph({ text: "" })], shading: shade ? { fill: "F9F9F9" } : undefined }),
          ],
        })
      );
    });
  } else {
    const expectedText = (s.steps || [])
      .map((st: UatStep) => st.expected || "")
      .filter(Boolean);

    const objectif = (s as any).objective || (s as any).Objective || "";
    const objectifEtapes = (objectif ? `${objectif} — Étapes :` : "Étapes :").trim();

    const shade = shadeForNextRow();
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({ children: [new Paragraph({ text: s.id || "" })], width: widthSpec(0), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(1), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: objectifEtapes })], width: widthSpec(2), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({
            children: expectedText.length
              ? expectedText.map((t) => new Paragraph({ text: t }))
              : [new Paragraph({ text: "" })],
            width: widthSpec(3),
            shading: shade ? { fill: "F9F9F9" } : undefined,
          }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(4), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(5), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Non exécuté" })], width: widthSpec(6), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "-" })], width: widthSpec(7), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], shading: shade ? { fill: "F9F9F9" } : undefined }),
        ],
      })
    );
  }

  const tbl = styledTable(rows);
  blocks.push(tbl);

  const examples = examplesBlockForScenario(idx, s);
  if (examples.length) blocks.push(...examples);

  blocks.push(HSPACE(0, GAP_AFTER_TEST));
  return blocks;
}

/* ---------- cas additionnels systématiques ---------- */
function renderErgonomie(idx: number): Block[] {
  const title = new Paragraph({
    children: [bold(`8.${idx} I – Ergonomie`)],
    spacing: { before: 200, after: 80 },
    keepNext: true,
  });

  const header = ["ID", "Pré‑conditions", "Objectif / Étapes", "Résultat attendu", "Priorité", "Évidences", "Statut - OK/KO", "Défaut lié", "Commentaires"];
  const rows: TableRow[] = [];

  rows.push(
    new TableRow({
      tableHeader: true,
      children: header.map((c, i) => tableHeaderCell(c, SCEN_COLS_PCT[i] || undefined)),
      cantSplit: true,
    })
  );

  let dataRowIndex = 0;
  const shadeNext = () => {
    dataRowIndex += 1;
    return dataRowIndex % 2 === 0;
  };
  const idText = `T${idx}`;

  {
    const shade = shadeNext();
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({ verticalMerge: "restart", children: [new Paragraph({ text: idText })], width: widthSpec(0), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ verticalMerge: "restart", children: [new Paragraph({ text: "" })], width: widthSpec(1), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Efficacité du parcours — Étapes :" })], width: widthSpec(2), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Objectif atteint avec un nombre d’étapes minimal" })], width: widthSpec(3), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(4), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(5), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Non exécuté" })], width: widthSpec(6), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "-" })], width: widthSpec(7), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], shading: shade ? { fill: "F9F9F9" } : undefined }),
        ],
      })
    );
  }

  {
    const shade = shadeNext();
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({ verticalMerge: "continue", children: [new Paragraph({ text: "" })], width: widthSpec(0), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ verticalMerge: "continue", children: [new Paragraph({ text: "" })], width: widthSpec(1), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Feedback d’action — Étapes :" })], width: widthSpec(2), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Retour immédiat et clair sur chaque action (chargement, succès, erreur)" })], width: widthSpec(3), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(4), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(5), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Non exécuté" })], width: widthSpec(6), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "-" })], width: widthSpec(7), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], shading: shade ? { fill: "F9F9F9" } : undefined }),
        ],
      })
    );
  }

  return [title, styledTable(rows), HSPACE(0, GAP_AFTER_TEST)];
}

function renderUX(idx: number): Block[] {
  const title = new Paragraph({
    children: [bold(`8.${idx} II – Expérience utilisateur`)],
    spacing: { before: 200, after: 80 },
    keepNext: true,
  });

  const header = ["ID", "Pré‑conditions", "Objectif / Étapes", "Résultat attendu", "Priorité", "Évidences", "Statut - OK/KO", "Défaut lié", "Commentaires"];
  const rows: TableRow[] = [];

  rows.push(
    new TableRow({
      tableHeader: true,
      children: header.map((c, i) => tableHeaderCell(c, SCEN_COLS_PCT[i] || undefined)),
      cantSplit: true,
    })
  );

  let dataRowIndex = 0;
  const shadeNext = () => {
    dataRowIndex += 1;
    return dataRowIndex % 2 === 0;
  };
  const idText = `T${idx}`;

  {
    const shade = shadeNext();
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({ verticalMerge: "restart", children: [new Paragraph({ text: idText })], width: widthSpec(0), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ verticalMerge: "restart", children: [new Paragraph({ text: "" })], width: widthSpec(1), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Clarté des libellés — Étapes :" })], width: widthSpec(2), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Libellés compréhensibles, sans jargon, intention évidente" })], width: widthSpec(3), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(4), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(5), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Non exécuté" })], width: widthSpec(6), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "-" })], width: widthSpec(7), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], shading: shade ? { fill: "F9F9F9" } : undefined }),
        ],
      })
    );
  }

  {
    const shade = shadeNext();
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({ verticalMerge: "continue", children: [new Paragraph({ text: "" })], width: widthSpec(0), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ verticalMerge: "continue", children: [new Paragraph({ text: "" })], width: widthSpec(1), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Accessibilité — Étapes :" })], width: widthSpec(2), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Contrastes et tailles lisibles, focus visible, clavier utilisable" })], width: widthSpec(3), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(4), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], width: widthSpec(5), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "Non exécuté" })], width: widthSpec(6), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "-" })], width: widthSpec(7), shading: shade ? { fill: "F9F9F9" } : undefined }),
          new TableCell({ children: [new Paragraph({ text: "" })], shading: shade ? { fill: "F9F9F9" } : undefined }),
        ],
      })
    );
  }

  return [title, styledTable(rows), HSPACE(0, GAP_AFTER_TEST)];
}

/* ---------- §17 : Annexes ---------- */
function annexesWithTestsList(entries: AnnexEntry[]): Paragraph[] {
  const out: Paragraph[] = [];
  out.push(
    new Paragraph(
      "Collez ici les évidences par scénario (Txx). Utilisez le nommage et la légende standard. Référencez les figures depuis les tableaux de scénario."
    )
  );

  for (const e of entries) {
    const label =
      e.id && e.id.trim()
        ? `T${e.idx} – [${e.id}] ${e.title} (Évidences)`
        : `T${e.idx} – ${e.title} (Évidences)`;
    out.push(
      new Paragraph({
        text: label,
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 160, after: 40 },
      })
    );
    out.push(HSPACE(0, 120));
  }

  return out;
}

/* ---------- Plan de tests (liste brute) ---------- */
function testPlanOverview(baseScenarios: UatScenario[]): Block[] {
  const rows: string[][] = [["N°", "ID", "Titre"]];
  // Scénarios de base
  baseScenarios.forEach((s, i) => {
    rows.push([`8.${i + 1}`, s.id || "", s.title || ""]);
  });
  // Ajouts systématiques
  const idxErgo = baseScenarios.length + 1;
  const idxUX = idxErgo + 1;
  rows.push([`8.${idxErgo}`, `T${idxErgo}`, "I – Ergonomie"]);
  rows.push([`8.${idxUX}`, `T${idxUX}`, "II – Expérience utilisateur"]);

  const title = new Paragraph({
    children: [bold("Plan de tests proposé — vue d’ensemble")],
    spacing: { before: 0, after: 80 },
    keepNext: true,
  });

  return [title, simpleTable(rows, [12, 20, 68]), HSPACE(0, 60)];
}

/* ---------- Préambule du chapitre 8 ---------- */
function evidencePreamble(): Paragraph {
  return new Paragraph({
    spacing: { before: 0, after: 120 },
    children: [
      bold("IMPORTANT — Évidences : "),
      new TextRun({
        text:
          "collez les captures réelles au §17 « Annexes et captures à insérer » et référencez‑les depuis chaque tableau de scénario.",
      }),
    ],
  });
}

/* ---------- document principal ---------- */
export async function renderUatSupportDocx(input: UatSupportInput): Promise<ProducedDoc> {
  const usId = input.workItemId ? String(input.workItemId) : "ID";
  const mainTitle = `Support de validation UAT – User Story ${usId} ${input.featureName}`;
  const agenda = computeAgendaDurations(input.scenarios || []);

  const baseScenarios = input.scenarios || [];
  const annexEntries: AnnexEntry[] = [];

  const sectionsScenarios: Block[] = [];
  baseScenarios.forEach((s, i) => {
    sectionsScenarios.push(...renderScenarioTable(i + 1, s));
    annexEntries.push({ idx: i + 1, id: s.id, title: s.title || "" });
  });

  let extraIdx = baseScenarios.length + 1;
  sectionsScenarios.push(...renderErgonomie(extraIdx));
  annexEntries.push({ idx: extraIdx, title: "I – Ergonomie" });
  extraIdx += 1;

  sectionsScenarios.push(...renderUX(extraIdx));
  annexEntries.push({ idx: extraIdx, title: "II – Expérience utilisateur" });

  const doc = new Document({
    sections: [
      {
        headers: {
          default: new Header({
            children: [new Paragraph({ children: [new TextRun({ text: "" })] })],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: ["Page ", PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES] })],
              }),
            ],
          }),
        },
        properties: {},
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: [bold(mainTitle)] }),
          HSPACE(0, 40),

          identityTable(usId, input.featureName),
          HSPACE(0, 40),

          h1("Sommaire"),
          new Paragraph("1. Objectif de la séance UAT"),
          new Paragraph("2. Contexte et périmètre"),
          new Paragraph("3. Pré‑requis d’accès"),
          new Paragraph("4. Rôles et responsabilités (RACI)"),
          new Paragraph("5. Critères d’entrée UAT"),
          new Paragraph("6. Critères d’acceptation et de sortie UAT"),
          new Paragraph("7. Agenda présentiel"),
          new Paragraph("8. Scénarios de test UAT"),
          new Paragraph("9. Données de test"),
          new Paragraph("10. Gestion des défauts"),
          new Paragraph("11. Évidences à collecter"),
          new Paragraph("12. Matrice de décision Go/No‑Go"),
          new Paragraph("13. Risques et plans de contingence"),
          new Paragraph("14. Traçabilité exigences ↔ tests"),
          new Paragraph("15. Checklists (avant, pendant, après)"),
          new Paragraph("16. Compte rendu et PV de validation"),
          new Paragraph("17. Annexes et captures à insérer"),
          HSPACE(0, 60),

          h1("1. Objectif de la séance UAT"),
          new Paragraph(
            "Décider la mise en production de la user story. Confirmer la valeur métier. Couvrir les scénarios critiques. Documenter la décision."
          ),
          HSPACE(0, 60),

          ...contextePerimetre(usId, input.featureName, input.description || "", input.rules || []),
          HSPACE(0, 60),

          h1("3. Pré‑requis d’accès"),
          new Paragraph("Rôles et comptes nominatifs. Environnement UAT stable. Données anonymisées. Outils de suivi défauts et capture. Conformité RGPD."),
          HSPACE(0, 60),

          h1("4. Rôles et responsabilités (RACI)"),
          simpleTable(
            [
              ["Activité", "R", "A", "C", "I"],
              ["Exécution UAT", "Métier", "QA", "PO", "Ops"],
              ["Triage défauts", "QA", "PO", "Dev", "Métier"],
              ["Décision Go/No‑Go", "PO", "Métier", "QA, Ops", "Dev"],
              ["PV de validation", "Facilitateur", "PO", "Métier", "Tous"],
            ],
            [50, 12, 12, 12, 14]
          ),
          HSPACE(0, 60),

          h1("5. Critères d’entrée UAT"),
          new Paragraph("Build installé et gelé. Notes de version disponibles. QA terminé. Risques listés. Plan de rollback prêt."),
          HSPACE(0, 60),

          h1("6. Critères d’acceptation et de sortie UAT"),
          new Paragraph("0 S1. ≤2 S2 avec contournement. 100 % scénarios critiques exécutés. Évidences complètes. Conformité OK."),
          HSPACE(0, 60),

          h1("7. Agenda présentiel"),
          simpleTable(
            [
              ["Séquence", "Durée"],
              ["Ouverture et périmètre", agenda.ouverture],
              ["Revue critères (points clés)", agenda.revue],
              ["Exécution scénarios", agenda.execution],
              ["Triage défauts et arbitrage", agenda.triage],
              ["Revue des évidences", agenda.evidences],
              ["Décision et PV", agenda.decision],
            ],
            [70, 30]
          ),
          HSPACE(0, 60),

          // ---- Chapitre 8
          h1("8. Scénarios de test UAT"),
          ...testPlanOverview(baseScenarios),
          evidencePreamble(),
          ...sectionsScenarios,

          h1("9. Données de test"),
          new Paragraph("Jeux anonymisés, profils, droits, seuils, dates, devises."),
          HSPACE(0, 40),

          h1("10. Gestion des défauts"),
          new Paragraph("S1–S4, P1–P4. Log → Triage → Fix → Re‑test → Clôture. S1 corrigé avant décision."),
          HSPACE(0, 40),

          h1("11. Évidences à collecter"),
          new Paragraph("Captures horodatées, exports, journaux applicatifs, builds, liens tickets."),
          HSPACE(0, 40),

          h1("12. Matrice de décision Go/No‑Go"),
          simpleTable(
            [
              ["Indicateur", "Seuil", "Constat", "Statut"],
              ["S1 ouverts", "= 0", "", ""],
              ["S2 ouverts", "≤ 2", "", ""],
              ["Couverture scénarios critiques", "= 100 %", "", ""],
              ["Évidences complètes", "Oui", "", ""],
              ["Conformité", "OK", "", ""],
            ],
            [40, 15, 25, 20]
          ),
          HSPACE(0, 40),

          h1("13. Risques et plans de contingence"),
          new Paragraph("Rollback, feature flag, hotfix, fenêtre de déploiement."),
          HSPACE(0, 40),

          h1("14. Traçabilité exigences ↔ tests"),
          new Paragraph("Story → critères → scénarios → défauts → décision."),
          HSPACE(0, 40),

          h1("15. Checklists (avant, pendant, après)"),
          new Paragraph("Avant: build, accès, données, notes de version, rollback."),
          new Paragraph("Pendant: évidences, suivi temps, triage."),
          new Paragraph("Après: PV signé, tickets, communication."),
          HSPACE(0, 40),

          h1("16. Compte rendu et PV de validation"),
          simpleTable(
            [
              ["Décision", "[Go | Go conditionnel | No‑Go]"],
              ["Conditions", "[si applicable]"],
              ["Signataires", "Métier, PO, QA, Release Manager"],
              ["Horodatage", "[AAAA‑MM‑JJ hh:mm]"],
              ["Actions", "Responsables et échéances"],
              ["Références", "Liens tickets et évidences"],
            ],
            [35, 65]
          ),
          HSPACE(0, 60),

          h1("17. Annexes et captures à insérer"),
          ...annexesWithTestsList(annexEntries),
        ],
      },
    ],
  });

  const outFile = path.join(os.tmpdir(), `Support_UAT_${Date.now()}.docx`);
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outFile, buffer);
  return { filePath: outFile };
}
