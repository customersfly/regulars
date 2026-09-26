type Fields = Record<string, string | File>;

/** `fields` as the body of a posted form. */
export function formOf(fields: Fields = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

/** `fields` posted to `url`, as far as a form action reads its event. Specs add the rest. */
export function formEvent(url: string, fields: Fields = {}) {
  return {
    url: new URL(url),
    request: new Request(url, { method: 'POST', body: formOf(fields) })
  };
}
