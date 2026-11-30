# Código-fonte do Age of Atenas

A versão jogável (pasta raiz do repositório) é gerada a partir destes arquivos.

| Pasta | O que tem |
| --- | --- |
| `export-gdevelop-original/` | O jogo original exportado do GDevelop (Jogo_atenas2): cenas, eventos compilados (`app/code*.js`), dados (`app/data.js`) e artes originais. |
| `melhorias/age-enhancements.js` | **Todo o código das melhorias** (história, capítulos, memórias, reinos, chefes, HUD, controles de toque, arco, escudo, poderes, diálogos, galeria, bestiário…). É JavaScript legível e comentado em português. É aqui que se edita o jogo. |
| `arte/` | Artes adicionadas: deuses, personagens e cenários do GDD, criaturas do pacote de sprites (8 quadros por folha), texturas de chão, arco e flecha. |
| `scripts-de-build/` | Scripts que montam o jogo: `build.sh` junta o export original + melhorias + artes; `patch_data.py`/`patch_code.py` ajustam cenas e eventos; `make_web.py`/`compact_web.py` geram a versão web; `pack_asar.py` gera o pacote do Windows. |
| `ferramentas-de-arte/` | Scripts Python que recortaram as artes do GDD e do pacote de sprites. |
| `testes/run.py` | Testes automáticos no navegador (Playwright) usados para conferir cada versão. |
| `LEIA-ME.txt` | Histórico de versões e controles. |

## Como montar
Os scripts usam caminhos fixos `/home/claude/...` (o ambiente onde foram escritos). Para rodar em outro computador, troque esses caminhos pelos da sua máquina. Precisa de Python 3 (com Pillow) e Node.js.

1. `bash scripts-de-build/build.sh` — monta `build/app/app` a partir do export + melhorias + artes.
2. `bash scripts-de-build/build-web.sh` — gera a versão web (a mesma da raiz deste repositório).
