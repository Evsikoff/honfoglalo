// Мелкие помощники для построения страницы без innerHTML (тексты вопросов вводят люди,
// поэтому всё вставляется как текст, а не как разметка).

// h('div', {class: 'x', onclick: fn}, 'текст', h('b', {}, '!')) → элемент
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = true;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...nodes(children));
  return el;
}

// fill(el, ...) — заменить содержимое элемента. В отличие от el.replaceChildren, понимает
// массивы и пропускает null/false (replaceChildren превратил бы их в текст «null»)
export function fill(el, ...children) {
  el.replaceChildren(...nodes(children));
  return el;
}

function nodes(children) {
  const out = [];
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    out.push(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return out;
}

// plural(5, 'вопрос', 'вопроса', 'вопросов') → 'вопросов'
export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
