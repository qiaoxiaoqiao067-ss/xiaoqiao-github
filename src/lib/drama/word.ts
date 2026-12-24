import { episode, scene } from "./model"
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const ns = "http://schemas.openxmlformats.org/"
const word = ns + "wordprocessingml/2006/main"
function escapeText(text: string) {
  return Array.from(text)
    .filter((c) => c.codePointAt(0)! >= 32 && c !== "\uFFFE" && c !== "\uFFFF")
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}
export async function makeWord(title: string, text: string, novel = false, report = false, fine = false) {
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  zip.file(
    "[Content_Types].xml",
    xml +
      '<Types xmlns="' +
      ns +
      'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      (fine
        ? '<Override PartName="/word/footer.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
        : "") +
      "</Types>",
  )
  zip.file(
    "_rels/.rels",
    xml +
      '<Relationships xmlns="' +
      ns +
      'package/2006/relationships"><Relationship Id="rId1" Type="' +
      ns +
      'officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  )
  function paragraph(line: string, size: number, heading = false, center = false, newPage = false) {
    return (
      "<w:p><w:pPr>" +
      (heading ? "<w:keepNext/>" : "") +
      (fine ? "<w:keepLines/>" : "") +
      (newPage ? "<w:pageBreakBefore/>" : "") +
      '<w:spacing w:before="' +
      (heading ? 160 : 0) +
      '" w:after="' +
      (heading ? 140 : 80) +
      '" w:line="360" w:lineRule="auto"/>' +
      (novel && !heading ? '<w:ind w:firstLine="480"/>' : "") +
      (center ? '<w:jc w:val="center"/>' : "") +
      '</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="' +
      (heading ? "黑体" : "宋体") +
      '"/>' +
      (heading ? "<w:b/>" : "") +
      '<w:sz w:val="' +
      size +
      '"/></w:rPr><w:t xml:space="preserve">' +
      escapeText(line) +
      "</w:t></w:r></w:p>"
    )
  }
  if (fine) {
    zip.file(
      "word/footer.xml",
      xml +
        '<w:ftr xmlns:w="' +
        word +
        '"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr="PAGE"/></w:p></w:ftr>',
    )
    zip.file(
      "word/_rels/document.xml.rels",
      xml +
        '<Relationships xmlns="' +
        ns +
        'package/2006/relationships"><Relationship Id="footer" Type="' +
        ns +
        'officeDocument/2006/relationships/footer" Target="footer.xml"/></Relationships>',
    )
  }
  let epCount = 0
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const paragraphs = lines.map((l) => {
    if (fine && ["分集索引", "人物表", "校注"].includes(l)) return paragraph(l, 30, true, false, l === "校注")
    if (fine && l.startsWith("第 ")) return paragraph(l, 23)
    if (report)
      return paragraph(l, /^0[1-5]　/.test(l) ? 28 : 23, /^0[1-5]　/.test(l) || /^第\d+集 · /.test(l))
    if (novel) return paragraph(l, 24, /^第.{1,9}[章节卷]/.test(l))
    if (episode.test(l)) return paragraph(l, 32, true, true, fine || epCount++ > 0)
    if (scene.test(l)) return paragraph(l, 28, true)
    return paragraph(l, 24, /^人物[：:]/.test(l))
  })
  // Repeat the scene and cast on each continued page without guessing pagination.
  if (fine) {
    for (let i = 0; i + 2 < lines.length; i++) {
      if (!scene.test(lines[i]) || !/^人物[：:]/.test(lines[i + 1])) continue
      let end = i + 2
      while (
        end < lines.length &&
        !episode.test(lines[end]) &&
        !scene.test(lines[end]) &&
        lines[end] !== "校注"
      )
        end++
      if (end === i + 2) continue
      for (let j = i; j < end; j++) {
        paragraphs[j] =
          (j === i
            ? '<w:tbl><w:tblPr><w:tblW w:w="9190" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="9190"/></w:tblGrid>'
            : "") +
          "<w:tr><w:trPr><w:cantSplit/>" +
          (j < i + 2 ? "<w:tblHeader/>" : "") +
          '</w:trPr><w:tc><w:tcPr><w:tcW w:w="9190" w:type="dxa"/></w:tcPr>' +
          paragraphs[j] +
          "</w:tc></w:tr>" +
          (j === end - 1
            ? '</w:tbl><w:p><w:pPr><w:spacing w:line="20" w:lineRule="exact"/></w:pPr></w:p>'
            : "")
      }
      i = end - 1
    }
  }
  zip.file(
    "word/document.xml",
    xml +
      '<w:document xmlns:w="' +
      word +
      '"><w:body>' +
      paragraph(title, 38, true, true) +
      paragraphs.join("") +
      "<w:sectPr>" +
      (fine
        ? '<w:footerReference xmlns:r="' +
          ns +
          'officeDocument/2006/relationships" w:type="default" r:id="footer"/>'
        : "") +
      '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1360" w:right="1360" w:bottom="1360" w:left="1360" w:header="680" w:footer="680" w:gutter="0"/></w:sectPr></w:body></w:document>',
  )
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" })
}
export async function download(title: string, text: string, novel = false, report = false, fine = false) {
  const buffer = await makeWord(report ? title + " · 短测报告" : title, text, novel, report, fine)
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(buffer)], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
  )
  const a = document.createElement("a")
  a.href = url
  a.download =
    title.replace(/[\\/:*?"<>|]/g, "_") + (report ? "_短测报告" : novel ? "_小说原文" : "_分场剧本") + ".docx"
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 20000)
}
