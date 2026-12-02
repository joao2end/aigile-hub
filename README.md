# Hub Aigile

O hub é o lugar único de um time que trabalha com o [Aigile](https://aigile.2-end.online): fila,
intenções, decisões, check-ins, harness e o canal do cliente, num serviço que fala MCP. Qualquer
assistente de IA compatível se liga a ele com o endereço e o token da pessoa, e o hub cobra as
regras do framework em cada chamada.

É uma sugestão de implementação. O framework pede só as cinco condições do capítulo 10 do livro,
e cada time pode montar o próprio hub.

- Guia completo (peças, MCP, contas, dados, arquitetura, instalação): https://aigile-hub.2-end.online
- Hub aberto para criar conta e projeto: https://aigile-hub.2-end.online/entrar?conta=nova

## O que há aqui

| Pasta | O que é |
|---|---|
| `hub/` | O hub para o dia a dia: Nuxt 4, Postgres (ou PGlite), contas, vários projetos, interface web, instalação com Docker. Veja `hub/README.md` |
| `kit/` | As regras do framework (ferramentas MCP, roteiros, harness inicial) e um hub mínimo que grava em arquivos. O `hub/` importa o kit sem copiar código. Veja `kit/README.md` |

## Experimentar na sua máquina

Precisa de Node 22 e pnpm.

```bash
git clone https://github.com/joao2end/aigile-hub.git
cd aigile-hub
pnpm install
pnpm demo
```

Abre `http://127.0.0.1:3100` com a semana de exemplo e o login escolhendo uma pessoa.

## Instalar num servidor

Com Docker, na raiz do repositório:

```bash
sh hub/install.sh hub.exemplo.com
```

Sem domínio, o hub atende em `http://localhost:3000`; com `--lan`, na rede local. No Windows,
`powershell -ExecutionPolicy Bypass -File hub\install.ps1`. Numa plataforma de contêineres
(Dokploy, Coolify e parecidas), use o Dockerfile `hub/Dockerfile` com o contexto na raiz, porta
3000 e um volume em `/data`.

## Testes

```bash
pnpm test
```
