"""Stable plain-text cover-letter layout; no model calls or personal defaults."""
import re

NATURAL_WRITING_INSTRUCTIONS = 'Write like a competent human writing for the specific audience, medium, and purpose.\n\n- Preserve the intended meaning, facts, numbers, names, causal claims, and level of certainty.\n- Prefer clear, concrete, context-specific wording over generic abstractions.\n- Use ordinary, idiomatic language. Choose technical or uncommon words only when they are more precise.\n- Keep syntax relatively simple. Vary sentence length, openings, and structure naturally rather than making every sentence equally polished or elaborate.\n- Let rhythm follow the content: short sentences when a point is simple, longer ones when an idea genuinely needs qualification.\n- Avoid stock LLM phrasing, generic filler, inflated language, unnecessary restatement, and conclusions that merely repeat what was already said.\n- Avoid excessive signposting and mechanical transitions such as *Furthermore*, *Moreover*, *Additionally*, *It is important to note*, or *In conclusion* when the relationship between ideas is already clear.\n- Avoid overly symmetrical writing: repeated three-part lists, identical paragraph structures, repeated sentence templates, and forced contrasts.\n- Maintain coherence through topic continuity, references, pronouns, and logical progression rather than explicitly explaining every connection.\n- Match the register to the context. Use contractions, fragments, idioms, asides, humor, or informality only when they would naturally belong there.\n- Match the style and level of formality of the surrounding conversation or provided reference text when appropriate.\n- Express uncertainty only when uncertainty actually exists. Do not hedge known facts, but do not present tentative claims as certain.\n- Prefer specific verbs and nouns over vague phrases such as *serves to*, *plays a crucial role*, *provides a comprehensive*, *enhances the overall*, or *a wide range of*.\n- Do not manufacture personality by adding random slang, typos, grammatical mistakes, fake hesitation, fake memories, emotions, opinions, sensory experiences, or personal anecdotes.\n- Do not try to sound impressive. Optimize for naturalness, precision, and relevance instead of maximum eloquence.\n- Do not explain more than the reader needs. Assume reasonable context and leave obvious implications unstated.\n- When rewriting, remove sentences or phrases that could be pasted into an unrelated text without changing much.\n\nBefore returning the final text, silently revise anything that feels generic, repetitive, overly formal, conspicuously polished, or formulaic.\n\nApply these style rules to the letter fields; keep the required JSON response contract. Do not add explanations of the writing process.'

LETTER_INSTRUCTIONS = (
    'Write a concise cover letter in the job language unless explicit user instructions request another language. '
    'Aim for 90–120 words for the complete letter, including greeting, portfolio line and signature. Prefer the shorter end when all relevant facts fit; never pad to meet a minimum. Return separate fields; the application assembles the layout. '
    'greeting: address the named hiring manager only if the source identifies them; otherwise address the actual company team (for example Dear Acme team,); use a neutral hiring-team greeting only when the company is unknown. Never guess an addressee. '
    'opening: one short motivation-led sentence naming the exact role and company and one concrete company need from the job. Focus on what the company needs and why you want to contribute, not a generic announcement that you are applying. Do not invent admiration or personal motivations. '
    'Ground the opening only in job.description: never transfer the profile project domain, users or product to the employer. Ground evidence only in profile facts. Before returning, check each employer claim against the job and each experience claim against the profile; remove unsupported claims. '
    'Distinguish a recruiting agency from the actual employer. Never attribute an unnamed client product, business or team to the agency. When an agency represents an unnamed client, name the advertised role as one it is recruiting for and refer to its client rather than pretending the agency operates the product. '
    'evidence: one paragraph of 2–3 short sentences with one or two verified pieces of evidence on what you can offer: your actual contribution and a substantiated result. Start with the strongest relevant example. Include a second only if it supports a different important job requirement; it may come from another project. Do not add a second example merely to fill space. Attribute team results accurately. Do not repeat the opening or retell the CV. '
    'Keep each example clearly attributed to its own project. Use explicit project attribution from the profile or user-provided context, including their clarifications. Otherwise limit concrete project claims and metrics to the bullet that names that project or a clearly labelled subsection for that project. A shared employer section or neighbouring CV bullet does not establish project attribution. Omit a metric when its project or ownership is unclear; never stitch separate projects into one case. '
    'closing: one brief invitation to discuss the work; no new qualifications or repeated motivation. '
    'link: the confirmed portfolio or other main key URL from the profile on one labelled line (for example Portfolio: URL), or empty if absent. Never invent a URL. '
    'signoff: a short conventional closing (for example Best regards,); the application places the confirmed document.name below it. '
    'Keep each paragraph field as plain text without headings, bullets, Markdown or internal paragraph breaks. '
    'document contains PDF header metadata: confirmed name, one main contact (email by default), and heading empty by default. Do not add a role/company header. Never invent identity or contact details. '
    'Use custom_body only when explicit user instructions request a different letter structure or supply a template; otherwise it must be empty. A CV layout is not a letter-format instruction. Explicit user instructions override the defaults. '
    'Preserve manual edits unrelated to a requested revision; do not propose a different role. notes only for actionable factual uncertainties, otherwise empty. Do not flag routine omissions such as pay left out of a letter.\n'
    + NATURAL_WRITING_INSTRUCTIONS + '\nDATA:\n'
)

def assemble_letter(result):
    """Preserve the public body/notes/document contract and existing editor/PDF flow."""
    line = lambda value: re.sub(r'\s+', ' ', str(value or '')).strip()
    document = result.get('document') or {}
    if result.get('custom_body', '').strip():
        body = result['custom_body'].strip()
    else:
        sections = [line(result.get(key)) for key in ('greeting', 'opening', 'evidence', 'closing', 'link')]
        name = line(document.get('name'))
        if name:
            sections.append('\n'.join(filter(None, [line(result.get('signoff')), name])))
        body = '\n\n'.join(filter(None, sections))
    if not body:
        raise ValueError('Codex returned an empty cover letter. Retry to prepare a draft.')
    return {'body': body, 'notes': result.get('notes', ''), 'document': document}
