import { convertLatexToMathMl } from '../src/public/mathlive-ssr';

/** The markup without the invisible times sign, which only serves speech. */
const mathML = (latex: string) =>
  convertLatexToMathMl(latex).replaceAll('<mo>&#8290;</mo>', '');

const AB = '<mrow><mi>A</mi><mi>B</mi></mrow>';
const APPLY = '<mo>&#x2061;</mo>';

describe('MATHML: NUMBERS', () => {
  test.each([
    ['3{,}14', '<mn>3,14</mn>'],
    ['1{,}234{,}567', '<mn>1,234,567</mn>'],
    ['2{,}5^2', '<msup><mn>2,5</mn><mn>2</mn></msup>'],
    ['3.14', '<mn>3.14</mn>'],
    ['\\mathbf{1}2', '<mrow><mn mathvariant="bold">1</mn><mn>2</mn></mrow>'],
    ['\\mathbf{3{,}14}', '<mn mathvariant="bold">3,14</mn>'],
    [
      '(1,5)',
      '<mrow><mo>(</mo><mrow><mn>1</mn><mo separator="true">,</mo><mn>5</mn></mrow><mo>)</mo></mrow>',
    ],
  ])('%s', (latex, expected) => expect(mathML(latex)).toBe(expected));
});

describe('MATHML: LINES, ACCENTS, BRACES AND ARROWS', () => {
  test.each([
    [
      '\\overline{AB}',
      `<mover accent="true">${AB}<mo stretchy="true">‾</mo></mover>`,
    ],
    [
      '\\underline{AB}',
      `<munder accentunder="true">${AB}<mo stretchy="true">‾</mo></munder>`,
    ],
    [
      '\\overline{x}^2',
      '<msup><mover accent="true"><mi>x</mi><mo stretchy="true">‾</mo></mover><mn>2</mn></msup>',
    ],
    ['\\bar{x}', '<mover accent="true"><mi>x</mi><mo>&#x02c9;</mo></mover>'],
    ['\\mathring{A}', '<mover accent="true"><mi>A</mi><mo>˚</mo></mover>'],
    ['\\dddot{x}', '<mover accent="true"><mi>x</mi><mo>\u20db</mo></mover>'],
    [
      '\\widehat{AB}',
      `<mover accent="true">${AB}<mo stretchy="true">^</mo></mover>`,
    ],
    [
      '\\widetilde{AB}',
      `<mover accent="true">${AB}<mo stretchy="true">~</mo></mover>`,
    ],
    [
      '\\overparen{AB}',
      `<mover accent="true">${AB}<mo stretchy="true">⏜</mo></mover>`,
    ],
    [
      '\\overrightarrow{AB}',
      `<mover accent="true">${AB}<mo stretchy="true">→</mo></mover>`,
    ],
    [
      '\\underrightarrow{AB}',
      `<munder accentunder="true">${AB}<mo stretchy="true">→</mo></munder>`,
    ],
    [
      '\\overbrace{AB}^{n}',
      `<mover><mover>${AB}<mo stretchy="true">⏞</mo></mover><mi>n</mi></mover>`,
    ],
    [
      '\\underbrace{AB}_{n}',
      `<munder><munder>${AB}<mo stretchy="true">⏟</mo></munder><mi>n</mi></munder>`,
    ],
    ['\\xrightarrow{t}', '<mover><mo stretchy="true">→</mo><mi>t</mi></mover>'],
    [
      '\\xrightarrow[p]{t}',
      '<munderover><mo stretchy="true">→</mo><mi>p</mi><mi>t</mi></munderover>',
    ],
    ['\\xrightarrow{}', '<mo stretchy="true">→</mo>'],
    ['\\stackrel{?}{=}', '<mover><mo>=</mo><mi>?</mi></mover>'],
    [
      '\\overset{a}{\\underset{b}{x}}',
      '<munderover><mi>x</mi><mi>b</mi><mi>a</mi></munderover>',
    ],
    [
      '\\underset{x}{\\frac{a}{b}}',
      '<munder><mfrac><mi>a</mi><mi>b</mi></mfrac><mi>x</mi></munder>',
    ],
  ])('%s', (latex, expected) => expect(mathML(latex)).toBe(expected));
});

describe('MATHML: FRACTIONS AND FENCES', () => {
  const binomial =
    '<mrow><mo fence="true">(</mo><mfrac linethickness="0"><mi>n</mi><mi>k</mi></mfrac><mo fence="true">)</mo></mrow>';
  test.each([
    ['\\binom{n}{k}', binomial],
    ['\\binom{n}{k}^2', `<msup>${binomial}<mn>2</mn></msup>`],
    [
      '\\left(\\frac{a}{b}\\right)',
      '<mrow><mo fence="true">(</mo><mfrac><mi>a</mi><mi>b</mi></mfrac><mo fence="true">)</mo></mrow>',
    ],
    [
      '\\left\\|x\\right\\|',
      '<mrow><mo fence="true">∥</mo><mi>x</mi><mo fence="true">∥</mo></mrow>',
    ],
  ])('%s', (latex, expected) => expect(mathML(latex)).toBe(expected));

  test('a matrix has its delimiters', () => {
    const markup = mathML('\\begin{pmatrix}a\\\\b\\end{pmatrix}');
    expect(markup).toMatch(/^<mrow><mo fence="true">\(<\/mo><mtable/);
    expect(markup).toMatch(/<\/mtable><mo fence="true">\)<\/mo><\/mrow>$/);
  });
});

describe('MATHML: COLORS', () => {
  const colored = (color: string, body: string) =>
    `<mstyle mathcolor="${color}">${body}</mstyle>`;
  const red = (body: string) => colored('#c00000', body);
  test.each([
    [
      '\\textcolor{#C00000}{x}+y',
      `<mrow>${red('<mi>x</mi>')}<mo>+</mo><mi>y</mi></mrow>`,
    ],
    [
      '\\textcolor{#C00000}{\\frac{a}{b}}',
      red('<mfrac><mi>a</mi><mi>b</mi></mfrac>'),
    ],
    [
      '\\frac{\\textcolor{#C00000}{a}}{b}',
      `<mfrac>${red('<mi>a</mi>')}<mi>b</mi></mfrac>`,
    ],
    // The script has the color of the formula, not of its base
    [
      '\\textcolor{#C00000}{a}^2',
      `<msup>${red('<mi>a</mi>')}<mn>2</mn></msup>`,
    ],
    ['\\textcolor{#C00000}{a^2}', red('<msup><mi>a</mi><mn>2</mn></msup>')],
    [
      '\\textcolor{#C00000}{12}34',
      `<mrow>${red('<mn>12</mn>')}<mn>34</mn></mrow>`,
    ],
    [
      '\\textcolor{#C00000}{a\\textcolor{#0000FF}{b}}',
      `<mrow>${red('<mi>a</mi>')}${colored('#0000ff', '<mi>b</mi>')}</mrow>`,
    ],
    ['{\\color{#C00000}x}y', `<mrow>${red('<mi>x</mi>')}<mi>y</mi></mrow>`],
  ])('%s', (latex, expected) => expect(mathML(latex)).toBe(expected));
});

describe('MATHML: FUNCTIONS AND SCRIPTS', () => {
  const x = '<mrow><mo>(</mo><mi>x</mi><mo>)</mo></mrow>';
  test.each([
    ['\\sin x', `<mrow><mi>sin</mi>${APPLY}<mi>x</mi></mrow>`],
    [
      '\\sin^2 x',
      `<mrow><msup><mi>sin</mi><mn>2</mn></msup>${APPLY}<mi>x</mi></mrow>`,
    ],
    ['\\operatorname{tg}x', `<mrow><mi>tg</mi>${APPLY}<mi>x</mi></mrow>`],
    [
      '\\lim_{n}a',
      `<mrow><munder><mi>lim</mi><mi>n</mi></munder>${APPLY}<mi>a</mi></mrow>`,
    ],
    [
      '\\operatorname*{argmax}_n a',
      `<mrow><munder><mi>argmax</mi><mi>n</mi></munder>${APPLY}<mi>a</mi></mrow>`,
    ],
    ['f(x)', `<mrow><mi>f</mi>${APPLY}${x}</mrow>`],
    // The mark is after the scripts: a script has one base
    ["f'(x)", `<mrow><msup><mi>f</mi><mi>′</mi></msup>${APPLY}${x}</mrow>`],
    ['f+g', '<mrow><mi>f</mi><mo>+</mo><mi>g</mi></mrow>'],
    [
      '{}^{14}_{6}C',
      '<mrow><msubsup><mrow></mrow><mn>6</mn><mn>14</mn></msubsup><mi>C</mi></mrow>',
    ],
  ])('%s', (latex, expected) => expect(mathML(latex)).toBe(expected));
});

describe('MATHML: CHEMISTRY', () => {
  const mi = (symbol: string) => `<mi mathvariant="normal">${symbol}</mi>`;
  test.each([
    ['\\ce{H2O}', `<mrow><msub>${mi('H')}<mn>2</mn></msub>${mi('O')}</mrow>`],
    [
      '\\ce{SO4^2-}',
      `<msubsup>${mi('SO')}<mn>4</mn><mrow><mn>2</mn><mo>−</mo></mrow></msubsup>`,
    ],
    [
      '\\ce{^{14}_{6}C}',
      `<mrow><msubsup><mrow></mrow><mn>6</mn><mn>14</mn></msubsup>${mi('C')}</mrow>`,
    ],
    [
      '\\ce{A ->[t] B}',
      `<mrow>${mi('A')}<mover><mo stretchy="true">→</mo>${mi('t')}</mover>${mi('B')}</mrow>`,
    ],
    // What is after an arrow is cleaned as well
    [
      '\\ce{A -> H2}',
      `<mrow>${mi('A')}<mrow><mo stretchy="true">→</mo><msub>${mi('H')}<mn>2</mn></msub></mrow></mrow>`,
    ],
  ])('%s', (latex, expected) => expect(mathML(latex)).toBe(expected));
});

describe('MATHML: STYLES, SPACES AND CONTENT OF OTHER COMMANDS', () => {
  test.each([
    ['\\mathcal{L}', '<mi mathvariant="script">L</mi>'],
    ['\\boldsymbol{v}', '<mi mathvariant="bold-italic">v</mi>'],
    ['\\boldsymbol{\\Omega}', '<mi mathvariant="bold">Ω</mi>'],
    ['\\text{Kč}', '<mtext>Kč</mtext>'],
    ['\\textbf{ab}', '<mtext mathvariant="bold">ab</mtext>'],
    ['a\\ b', '<mrow><mi>a</mi><mspace width="0.333em"/><mi>b</mi></mrow>'],
    [
      'a\\hspace{2em}b',
      '<mrow><mi>a</mi><mspace width="2em"/><mi>b</mi></mrow>',
    ],
    [
      'a\\hspace{9mu}b',
      '<mrow><mi>a</mi><mspace width="0.5em"/><mi>b</mi></mrow>',
    ],
    ['\\phantom{x}', '<mphantom><mi>x</mi></mphantom>'],
    [
      '\\hphantom{x}',
      '<mpadded height="0px" depth="0px"><mphantom><mi>x</mi></mphantom></mpadded>',
    ],
    [
      '\\vphantom{x}',
      '<mpadded width="0px"><mphantom><mi>x</mi></mphantom></mpadded>',
    ],
    ['\\not\\in', '<mo>∉</mo>'],
    ['\\mathrel{R}', '<mi>R</mi>'],
    ['\\href{https://example.com}{x}', '<mi>x</mi>'],
    ['\\fbox{x}', '<menclose notation="box"><mi>x</mi></menclose>'],
  ])('%s', (latex, expected) => expect(mathML(latex)).toBe(expected));

  // Named HTML entities are not XML
  test('no named entities', () =>
    expect(mathML('x\\ne\\frac{}{y}')).not.toMatch(
      /&(?!amp;|lt;|gt;|quot;)[a-z]/
    ));

  test('\\iff keeps its sign', () =>
    expect(mathML('a\\iff b')).toContain('<mo>⟺</mo>'));

  test('a color cannot add attributes', () =>
    expect(
      convertLatexToMathMl('\\textcolor{red" onclick="alert(1)}{x}')
    ).not.toMatch(/ onclick="/));
});
