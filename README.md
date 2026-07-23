# Simulado Interativo PC-PR — Agente — V6

Projeto estático pronto para GitHub Pages, com 100 questões, dois modos de resolução, comentários completos, ranking opcional via Supabase e feedback sonoro no treinamento.

## Áudios configurados

- **Acertou:** `assets/audio/acerto_final.mp3` — último arquivo “Vegeta, o miserável é um gênio” enviado.
- **Errou:** `assets/audio/erro_final.mp3` — último arquivo “Vegeta rindo” enviado.

Os sons tocam apenas no modo **Treinamento comentado**. No modo **Simulado real**, ficam bloqueados durante a prova para não revelar o resultado.

## Publicar no GitHub Pages

### Método automático incluído

1. Crie um repositório vazio no GitHub.
2. Envie **todo o conteúdo desta pasta para a raiz** do repositório.
3. Use a branch `main`.
4. Abra **Settings → Pages**.
5. Em **Build and deployment → Source**, selecione **GitHub Actions**.
6. Abra a aba **Actions** e aguarde o workflow **Publicar no GitHub Pages** concluir.
7. O endereço publicado aparecerá na execução do workflow e em **Settings → Pages**.

O arquivo responsável pelo deploy é `.github/workflows/pages.yml`.

### Envio pelo terminal

```bash
git init
git add .
git commit -m "Publica Simulado PC-PR V6"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/NOME-DO-REPOSITORIO.git
git push -u origin main
```

## Teste local

Abrir `index.html` diretamente funciona para a maior parte do projeto. Para testar de forma mais fiel:

```bash
python -m http.server 8000
```

Depois acesse `http://localhost:8000`.

## Ranking e métricas com Supabase

1. Crie um projeto no Supabase.
2. Execute `supabase.sql` no SQL Editor.
3. Copie `config.example.js` sobre `config.js` ou edite `config.js`.
4. Preencha somente:

```js
window.SUPABASE_CONFIG = {
  url: 'https://SEU-PROJETO.supabase.co',
  anonKey: 'SUA_CHAVE_ANON_PUBLICA'
};
```

Nunca coloque a chave `service_role` no GitHub.

## Google Analytics 4

Preencha o identificador público em `config.js`:

```js
window.APP_CONFIG = {
  gaMeasurementId: 'G-XXXXXXXXXX',
  feedbackAudio: {
    correct: 'assets/audio/acerto_final.mp3',
    wrong: 'assets/audio/erro_final.mp3'
  }
};
```

## Estrutura principal

```text
.
├── .github/workflows/pages.yml
├── assets/audio/
├── docs/
├── index.html
├── styles.css
├── app.js
├── questions.js
├── config.js
├── config.example.js
├── supabase.sql
├── SECURITY.md
└── NOTICE.md
```

## Atenção sobre o ranking

A nota ainda é calculada no navegador. Para um ranking informal de estudos, o sistema funciona. Para premiação ou competição séria, leia `SECURITY.md` e mova a correção para o servidor.

## Aviso

Material independente, não oficial e sem vínculo com a PCPR ou com a FGV.
