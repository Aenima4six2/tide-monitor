function hostname(authority: string) {
  if (!/^(?:\[[\da-f:.]+\]|[a-z\d.-]+)(?::\d{1,5})?$/i.test(authority)) return null;
  if (!URL.canParse('http://' + authority)) return null;
  return new URL('http://' + authority).hostname.replace(/\.$/, '');
}

export function allowedHostnames(bindings: string[], publicOrigin?: string) {
  const names = new Set(['localhost', '127.0.0.1', '[::1]']);
  for (const binding of bindings) {
    const parsed = hostname(
      binding.includes(':') && !binding.startsWith('[') ? '[' + binding + ']' : binding,
    );
    if (parsed && parsed !== '0.0.0.0' && parsed !== '[::]') names.add(parsed);
  }
  if (publicOrigin) names.add(new URL(publicOrigin).hostname.replace(/\.$/, ''));
  return (authority: string | undefined) => {
    const requested = authority && hostname(authority);
    return Boolean(requested && names.has(requested));
  };
}
