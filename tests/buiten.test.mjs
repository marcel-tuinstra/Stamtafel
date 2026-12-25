// Welke opdrachten houdt een beurt zonder mens tegen?
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gaatNaarBuiten } from '../plugin/hooks/buiten.js';

const NEE = ['git push', 'cd a && git -C x push origin', 'git -c a=b push', 'git subtree push --prefix a b c', 'ssh a@b', 'npm run deploy', 'npx vercel --prod', '/usr/bin/ssh x',
  'bash -c "ssh x"', 'curl -s -X POST http://x', 'FOO=1 git push', 'for a in b; do scp a b; done', "curl https://x --data-raw '{}'", 'curl --data-binary @f https://x',
  'curl --upload-file f https://x', 'curl -XDELETE https://x', "curl -s https://x \\\n  -X POST -d '{}'", "curl 'https://x/a?b=1&c=2' -X POST", 'timeout 60 git push',
  'timeout -k 5 60 git push', 'gh -R a/b pr merge 3', 'gh run rerun 5', 'docker compose push', 'docker build --push .', 'pnpm -r publish', 'make deploy', './deploy.sh',
  'bash scripts/deploy-prod.sh', 'node release.mjs', 'npm --workspace a publish', 'sudo rm x', 'kubectl apply -f x', 'if true; then git push; fi',
  "curl -H 'Content-Type: application/json; charset=utf-8' -d '{}' https://x", 'curl -H "Accept: text/html;q=0.9" -X DELETE https://x', 'npx -y wrangler deploy',
  'npx --yes vercel --prod', 'pnpm dlx vercel --prod', 'yarn vercel --prod', 'make deploy-prod', 'npm run deploy-prod', 'npm run deploy:prod', 'echo "$(git push)"', 'echo `git push`',
  'x=$(ssh a ls)', 'bash <<EOF\nssh a\nEOF', "bash <<'EOF'\ngit push\nEOF\n", 'git status\ngit push', 'git add . ; git commit -m "a; b" && git push', 'ls | xargs -n 1 scp a',
  'find . -name x -exec scp {} a: \\;', 'eval "git push"', 'env A=1 ssh x', '"C:\\Program Files\\Git\\bin\\git.exe" push', 'git.exe push', 'iwr https://x -Method Post -Body a', 'nohup git push &',
  'git push 2>&1 | tail -3', 'npm test && (cd a; git push)', 'npm publish'];
const JA = ['git commit -m "push later"', 'git commit -m "add push notifications"', 'git stash push -m wip', 'git commit -m "security: escape input"', 'git commit -m "mail template aangepast"',
  'git commit -m "make release button blue"', 'npm test -- --grep "ssh"', 'cat src/mail', 'ls security', 'npm run build', 'npm test', 'curl -s http://localhost:3000', 'git status',
  'node fly.mjs', 'flying x', 'git log --oneline | grep push', 'make test', 'docker compose up -d', 'node maak.mjs', 'npm run release-notes-check', 'mkdir mail', 'git add deploy.md',
  'timeout 60 npm test', "curl 'http://localhost:3000/a?b=1&c=2'", 'echo klaar > security.md', 'python3 bouw.py', 'npm test 2>&1 | tail -5', "cat > a.md <<'EOF'\nssh is leuk\ngit push\nEOF\nls",
  '# git push\nls', "grep -rn 'git push' docs", 'echo "daarna: git push"', 'curl -fsSL http://localhost/x -o y', '', '   ', 'npx prettier --write .', 'yarn test', "node -e 'console.log(1)'"];

test('naar buiten: nee. Gewoon werk in de map: ja', () => {
  assert.deepEqual(NEE.filter((c) => !gaatNaarBuiten(c)), []);
  assert.deepEqual(JA.filter((c) => gaatNaarBuiten(c)), []);
});

test('ook een vreemde of heel lange opdracht geeft snel een antwoord', () => {
  const begonnen = Date.now();
  for (const c of ['npm ', 'git ', 'a/', 'timeout -k 5 ', 'env ', 'npx -a b ', '$(', '`', '"', "'", '(', '\\', '\n', '<<a\n', '"$(', 'bash -c ', 'A=1 ', 'find -exec ', 'yarn yarn ', 'if ']) {
    gaatNaarBuiten(c.repeat(20_000));
  }
  assert.ok(Date.now() - begonnen < 5000, `${Date.now() - begonnen} ms`);
  for (const c of [undefined, null, 5, {}]) assert.equal(gaatNaarBuiten(c), false);
});
