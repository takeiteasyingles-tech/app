// Only independently owned sources qualify for a single-Worker release.
// In particular, tie-admin imports tie-app's mail service.
export function releaseScope(files) {
  const targets = new Set();
  for (const file of files) {
    if (/^(?:docs\/|README\.md$|CLAUDE\.md$|AGENTS\.md$)/.test(file)) continue;
    const local = /^apps\/(admin|app)\/(?:web\/|worker\/src\/routes\/)/.exec(file);
    if (!local) return ['app', 'admin'];
    targets.add(local[1]);
  }
  return [...targets].sort();
}

export function releaseOptions(args) {
  let since;
  for (const arg of args) {
    if (['--ack-unmerged', '--gates-only', '--plan'].includes(arg)) continue;
    if (!/^--since=[a-f0-9]{7,40}$/i.test(arg) || since) throw Error(`Opção inválida: ${arg}`);
    since = arg.slice(8);
  }
  return { since, plan: args.includes('--plan') };
}
