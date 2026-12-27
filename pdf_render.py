"""Render a reviewed letter; JSON stdin, PDF stdout. No network or shell calls."""
import io
import json
from pathlib import Path
import sys
from xml.sax.saxutils import escape
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer


def render(body):
    font = Path('/System/Library/Fonts/Supplemental/Arial.ttf')
    if not font.exists():
        raise RuntimeError('Не найден системный шрифт Arial.')
    pdfmetrics.registerFont(TTFont('Letter', str(font)))
    output = io.BytesIO()
    doc = SimpleDocTemplate(output, pagesize=A4, rightMargin=58, leftMargin=58,
                            topMargin=58, bottomMargin=58, title='Cover letter', author='')
    style = ParagraphStyle('Letter', fontName='Letter', fontSize=11, leading=16,
                           textColor=colors.HexColor('#202124'), spaceAfter=10)
    story = []
    for paragraph in body.strip().split('\n\n'):
        if paragraph.strip():
            story.append(Paragraph(escape(paragraph.strip()).replace('\n', '<br/>'), style))
    if not story:
        raise ValueError('Письмо пустое.')
    doc.build(story)
    return output.getvalue()

if __name__ == '__main__':
    payload = json.load(sys.stdin)
    sys.stdout.buffer.write(render(str(payload['body'])[:30000]))
