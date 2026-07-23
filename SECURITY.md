# Segurança e ranking

A versão atual calcula a nota no navegador. Isso é suficiente para um ranking informal de estudos, mas um usuário tecnicamente experiente pode manipular dados enviados ao Supabase.

Para competição, premiação ou ranking auditável:

1. mantenha o gabarito fora de `questions.js`;
2. envie somente as respostas para uma função protegida no servidor;
3. calcule a nota em Supabase Edge Function ou backend próprio;
4. permita que apenas o servidor grave pontuação e tempo;
5. use autenticação e limite tentativas por conta.

Nunca publique uma chave `service_role`. A chave `anon` do Supabase é pública por definição e deve ser protegida por políticas RLS adequadas.
