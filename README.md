# Chutepédia

Jogo de adivinhar o título de um artigo da Wikipedia em português. O texto começa todo escondido, menos as palavras "sem significado". Cada chute revela todas as ocorrências da palavra, e vocês ganham quando o título inteiro aparece.

Funciona como site estático, sem servidor e sem build.

## Jogar localmente

```bash
python3 -m http.server 8000
```

Depois abra http://localhost:8000. Não dá para abrir o `index.html` direto com dois cliques, porque o navegador bloqueia o carregamento dos arquivos de dados.

## Publicar no GitHub Pages (conta pessoal)

1. Crie um repositório vazio na sua conta pessoal, por exemplo `chutepedia`.
2. Nesta pasta, rode:
   ```bash
   git remote add origin https://github.com/SEU_USUARIO/chutepedia.git
   git push -u origin main
   ```
   Se este PC está logado em outra conta, o push pede login. Use a conta pessoal: um token pessoal como senha ou o `gh auth login` dela.
3. No repositório, abra **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root**.
4. Em um ou dois minutos o jogo fica em `https://SEU_USUARIO.github.io/chutepedia/`.

## Regras

**Mesma palavra**
- Maiúsculas e acentos não importam: `grecia` conta como `Grécia`.
- Flexões contam como a mesma palavra, via lematização por dicionário: `grego`, `grega`, `gregos` e `gregas` são iguais; `governou` é `governar`.
- **Famílias de palavras**: palavras da mesma família também contam juntas: `morte`, `morrer`, `morreu` e `morto`; `trabalho`, `trabalhar` e `trabalhador`; `governo` e `governador`; `ator` e `atriz`.
  - As famílias saem do radical (stemmer Snowball). Radicais de 6+ letras juntam sempre; de 5 letras juntam menos os da lista `[bloquear]`; de 4 letras só os da lista `[permitir4]`, porque a maioria mistura palavras diferentes (`parte`/`partido`, `porta`/`porto`).
  - Famílias irregulares (`vida`/`viver`, `eleição`/`eleger`) vêm da lista `[juntar]`.
  - Tudo isso fica em `tools/familias.txt`: para separar ou juntar palavras, edite o arquivo e regenere os dados.
- **Gentílicos**: lugar e gentílico são a mesma palavra (`Grécia` = `grego`, `França` = `francesa`, `Roma` = `romanos`). A lista está em `tools/gentilicos.tsv`.
- Palavras fora do dicionário, como nomes próprios e termos técnicos, só têm o plural reduzido.
- O dicionário base é de português europeu. A grafia brasileira (projeto, direção, elétrico) é gerada a partir dele, e as palavras brasileiras que faltavam (renomada, junina, futebolista) vêm do corretor do LibreOffice, filtradas por frequência de uso.
- Formas de mais de um verbo valem para os dois: `vi` é `ver` e `vir`.
- Chute que não revela nada novo não conta: repetido, já revelado por outro chute (`pai` depois de `pais`, `rádio` depois de `radio`) ou palavra que já aparecia (`tres`).

**Typos**
- Só corrige quando o chute **não é uma palavra que existe**. `caso` nunca vira `casa`.
- Tolerância: palavras com até 4 letras não são corrigidas; de 5 a 8 letras aceitam 1 erro; com 9 letras ou mais, 2 erros.
- Com uma correção possível, corrige direto e mostra `presidnte → presidente` na lista.
- Com empate entre opções, pergunta qual era. Se só uma das opções está no artigo (normalmente um nome próprio, como `madonma → Madonna`), fica com ela sem perguntar.
- Letra dobrada não importa para nomes do artigo: `madona` e `maddona` acertam `Madonna`, mesmo `madona` sendo uma palavra que existe. Vale só para palavras que aparecem sempre com maiúscula no artigo, então `caro` continua diferente de `carro`.
- Digitar de novo um typo já corrigido oferece as outras grafias, ou chutar como foi digitado. `Esc` fecha a escolha sem gastar chute.

**Já aparece revelado**
- Artigos, preposições, conjunções, pronomes, advérbios comuns e todos os números, inclusive romanos (XIV, III).
- Os verbos ser, estar, ter, haver, ir, poder, dever, tornar e ficar, em qualquer conjugação.
- Palavras genéricas (ano, parte, grande, novo, primeiro, números por extenso, meses…) também aparecem, **a menos que estejam no título**. Nesse caso ficam escondidas no texto todo.
- Todas as listas estão em `tools/stopwords.txt`.

**Modos**
- **Diário**: o mesmo artigo para todo mundo naquele dia.
- **Aleatório**: um artigo novo a cada partida.
- **Compartilhar**: o botão 🔗 copia um link `#artigo/<id>` (id da página na Wikipedia, sem o título) para outra pessoa jogar o mesmo artigo. O progresso de cada artigo compartilhado fica salvo à parte.
- O progresso fica salvo no navegador.

**Dica**
- O botão 💡 Dica revela a palavra escondida que mais aparece no texto, sem contar as do título.
- As dicas são contadas separadas dos chutes.

**Dicas de uso**
- Dá para mandar várias palavras de uma vez, separadas por espaço.
- Ao acertar, a página vai até a primeira ocorrência.
- Clicar num chute certo destaca todas as ocorrências. Para ir de uma a outra, use ▲ ▼ ou as setas do teclado; Esc fecha.
- "Esconder erros" deixa só os acertos na lista.
- Passar o mouse num bloco escondido mostra quantas letras ele tem.

## Regenerar os dados

```bash
# dicionário + famílias + stop words (depois de editar tools/stopwords.txt, tools/gentilicos.tsv ou tools/familias.txt)
pip install snowballstemmer
curl -o /tmp/lemmatization-pt.txt https://raw.githubusercontent.com/michmech/lemmatization-lists/master/lemmatization-pt.txt
curl -o /tmp/pt_BR.dic https://raw.githubusercontent.com/LibreOffice/dictionaries/master/pt_BR/pt_BR.dic
curl -o /tmp/pt_BR.aff https://raw.githubusercontent.com/LibreOffice/dictionaries/master/pt_BR/pt_BR.aff
curl -o /tmp/pt_br_full.txt https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/pt_br/pt_br_full.txt
python3 tools/expand_hunspell.py /tmp/pt_BR.dic /tmp/pt_BR.aff /tmp/formas_br.tsv
python3 tools/build_dict.py /tmp/lemmatization-pt.txt /tmp/formas_br.tsv /tmp/pt_br_full.txt

# lista de artigos (demora bastante: consulta a Wikipedia e o Wikidata com calma)
python3 tools/fetch_articles.py /tmp/candidatos.json
python3 tools/classify_articles.py /tmp/candidatos.json
python3 tools/build_articles.py /tmp/candidatos.json
```

### Quais artigos entram

A "fama" de um artigo é em quantas línguas a Wikipedia tem ele (dado do Wikidata). Pessoas, músicas, filmes/séries/jogos e times/bandas/empresas só entram se forem muito conhecidos, e cada tipo tem seu corte em `FAMA` no `tools/build_articles.py`:

| Tipo | Corte | No limite |
|---|---|---|
| Pessoas | 130 línguas | Lula, Maradona, Cleópatra |
| Músicas/álbuns | 60 | Thriller, Abbey Road |
| Filmes/séries/jogos | 90 | Pulp Fiction, Round 6 |
| Times/bandas/empresas | 100 | Corinthians, Led Zeppelin |
| Todo o resto | 35 | corta cidades pequenas, navios, eventos obscuros |

Também ficam de fora listas, datas, títulos com nome científico ("Panthera onca") e o que estiver em `tools/excluir.txt`.

## Créditos

- Textos: [Wikipedia em português](https://pt.wikipedia.org), CC BY-SA 4.0, buscados na hora pela API. Cada partida tem o link para o artigo original.
- Lematização: [lemmatization-lists](https://github.com/michmech/lemmatization-lists), de Michal Měchura, ODbL.
- Palavras brasileiras: [dicionário pt_BR do LibreOffice](https://github.com/LibreOffice/dictionaries/tree/master/pt_BR) (VERO), LGPLv3/MPL.
- Frequência de uso: [FrequencyWords](https://github.com/hermitdave/FrequencyWords), de Hermit Dave, CC BY-SA 4.0.
- Radicais das famílias: [Snowball](https://snowballstem.org) (stemmer de português), BSD.
