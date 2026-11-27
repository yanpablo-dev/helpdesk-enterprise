// Dados DEMONSTRATIVOS (fictícios). Empresa, pessoas, e-mails e chamados foram inventados.
// Todos os registros ficam com is_demo = TRUE e os e-mails usam o domínio reservado demo.helpdesk.local.
import { hashPassword } from './auth.js';
import { priorityFrom, DEFAULT_SLA, dueDates } from './sla.js';

export const DEMO_PASSWORD = 'demo1234';
export const DEMO_DOMAIN = 'demo.helpdesk.local';

// gerador pseudoaleatório determinístico: os mesmos dados a cada execução
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEAMS = [
  { key: 'n1', name: 'Service Desk N1', description: 'Primeiro atendimento: triagem, dúvidas e soluções rápidas.', escalate: 'infra' },
  { key: 'infra', name: 'Infraestrutura e Redes N2', description: 'Servidores, rede, VPN, Wi-Fi e telefonia.' },
  { key: 'sist', name: 'Sistemas Corporativos', description: 'ERP, e-mail corporativo, Microsoft 365 e aplicações de negócio.', escalate: 'infra' },
  { key: 'acesso', name: 'Acessos e Segurança', description: 'Contas, permissões, MFA e incidentes de segurança.', escalate: 'infra' },
];

const CATEGORIES = [
  { key: 'senha', name: 'Senha e bloqueio de conta', team: 'acesso', type: 'incidente' },
  { key: 'acesso', name: 'Novo acesso / permissão', team: 'acesso', type: 'requisicao' },
  { key: 'email', name: 'E-mail e Microsoft 365', team: 'sist', type: 'incidente' },
  { key: 'erp', name: 'ERP (financeiro, compras, estoque)', team: 'sist', type: 'incidente' },
  { key: 'impressora', name: 'Impressoras e digitalização', team: 'n1', type: 'incidente' },
  { key: 'hardware', name: 'Computador e periféricos', team: 'n1', type: 'incidente' },
  { key: 'software', name: 'Instalação de software', team: 'n1', type: 'requisicao' },
  { key: 'rede', name: 'Rede, Wi-Fi e Internet', team: 'infra', type: 'incidente' },
  { key: 'vpn', name: 'VPN e acesso remoto', team: 'infra', type: 'incidente' },
  { key: 'seguranca', name: 'Phishing e segurança', team: 'acesso', type: 'incidente' },
  { key: 'equipamento', name: 'Solicitação de equipamento', team: 'n1', type: 'requisicao' },
];

const STAFF = [
  { name: 'Helena Prado', email: 'admin', role: 'admin', department: 'Coordenação de TI', teams: ['n1', 'infra', 'sist', 'acesso'] },
  { name: 'Rafael Monteiro', email: 'tecnico', role: 'tecnico', department: 'TI — Service Desk', teams: ['n1', 'acesso'] },
  { name: 'Bianca Teixeira', email: 'bianca.teixeira', role: 'tecnico', department: 'TI — Service Desk', teams: ['n1'] },
  { name: 'Diego Albuquerque', email: 'diego.albuquerque', role: 'tecnico', department: 'TI — Infraestrutura', teams: ['infra'] },
  { name: 'Larissa Moura', email: 'larissa.moura', role: 'tecnico', department: 'TI — Sistemas', teams: ['sist'] },
  { name: 'Thiago Nascimento', email: 'thiago.nascimento', role: 'tecnico', department: 'TI — Segurança', teams: ['acesso', 'infra'] },
  { name: 'Camila Duarte', email: 'camila.duarte', role: 'tecnico', department: 'TI — Sistemas', teams: ['sist', 'n1'] },
];

const REQUESTER_NAMES = [
  ['Ana Beatriz Lima', 'Financeiro'], ['Bruno Carvalho', 'Comercial'], ['Carla Mendes', 'Recursos Humanos'],
  ['Daniel Rocha', 'Logística'], ['Eduarda Pires', 'Financeiro'], ['Felipe Andrade', 'Compras'],
  ['Gabriela Souza', 'Marketing'], ['Henrique Barros', 'Diretoria'], ['Isabela Martins', 'Jurídico'],
  ['João Victor Ramos', 'Comercial'], ['Karina Freitas', 'Atendimento ao Cliente'], ['Lucas Fernandes', 'Logística'],
  ['Mariana Castro', 'Controladoria'], ['Nicolas Ribeiro', 'Produção'], ['Olívia Cardoso', 'Recursos Humanos'],
  ['Paulo Henrique Dias', 'Compras'], ['Renata Gomes', 'Atendimento ao Cliente'], ['Samuel Correia', 'Produção'],
  ['Tatiane Vieira', 'Marketing'], ['Vinícius Araújo', 'Comercial'], ['Yasmin Lopes', 'Financeiro'],
  ['Otávio Reis', 'Qualidade'], ['Priscila Nunes', 'Qualidade'], ['Rodrigo Batista', 'Diretoria'],
];

// modelos de chamados por categoria: [título, descrição, solução, impacto/urgência típicos]
const TEMPLATES = {
  senha: [
    ['Conta bloqueada após tentativas de login', 'Minha conta foi bloqueada depois que errei a senha algumas vezes. Não consigo entrar no computador.', 'Conta desbloqueada no AD e senha temporária enviada. Orientado sobre o autoatendimento de senha.', ['medio', 'alta']],
    ['Senha expirada no computador', 'Apareceu a mensagem de senha expirada e o sistema não aceita a nova senha.', 'Usuário trocou a senha seguindo a política (12 caracteres). Cache de credenciais limpo.', ['baixo', 'media']],
    ['Não recebo o código do MFA', 'O aplicativo autenticador parou de gerar códigos depois que troquei de celular.', 'Método MFA redefinido e novo dispositivo registrado com o usuário.', ['medio', 'alta']],
  ],
  acesso: [
    ['Acesso à pasta compartilhada do Financeiro', 'Preciso de acesso de leitura à pasta \\\\arquivos\\Financeiro\\Relatorios para fechar o mês.', 'Usuário incluído no grupo GG_FIN_Relatorios_Leitura após aprovação do gestor.', ['baixo', 'media']],
    ['Liberar perfil no ERP para novo colaborador', 'Novo colaborador começa segunda-feira e precisa do perfil de compras no ERP.', 'Perfil COMPRAS_ANALISTA atribuído e credenciais entregues ao gestor.', ['medio', 'media']],
    ['Acesso ao sistema de BI', 'Preciso visualizar os painéis de vendas no sistema de BI.', 'Licença de visualizador atribuída e workspace Comercial compartilhado.', ['baixo', 'baixa']],
  ],
  email: [
    ['Outlook não sincroniza a caixa de entrada', 'Os e-mails novos não aparecem no Outlook desde hoje cedo, mas aparecem no webmail.', 'Perfil do Outlook recriado e arquivo OST reconstruído. Sincronização normalizada.', ['medio', 'media']],
    ['Caixa de e-mail cheia', 'Estou recebendo aviso de que a caixa de correio está quase cheia e não consigo enviar.', 'Arquivamento online habilitado e itens antigos movidos para o arquivo morto.', ['baixo', 'alta']],
    ['E-mails para cliente voltando', 'Mensagens para o domínio de um cliente retornam com erro 550.', 'Domínio do cliente estava em lista de bloqueio do filtro; regra corrigida e entrega testada.', ['medio', 'alta']],
    ['Teams sem áudio nas reuniões', 'Nas reuniões do Teams ninguém me ouve, mas o microfone funciona em outros programas.', 'Dispositivo padrão ajustado no Teams e driver de áudio atualizado.', ['baixo', 'media']],
  ],
  erp: [
    ['Erro ao emitir nota fiscal no ERP', 'Ao transmitir a NF-e aparece "rejeição 539 - duplicidade". Faturamento parado.', 'Nota estava autorizada na SEFAZ; status sincronizado no ERP e fila de transmissão liberada.', ['alto', 'alta']],
    ['Relatório de contas a pagar não abre', 'O relatório de títulos a pagar fica carregando e não termina.', 'Índice da tabela de títulos recriado; relatório voltou a gerar em segundos.', ['medio', 'media']],
    ['ERP lento no módulo de estoque', 'O módulo de estoque está muito lento para todos da Logística.', 'Sessões travadas encerradas no servidor de aplicação e job de inventário reagendado para a madrugada.', ['alto', 'media']],
    ['Pedido de compra travado na aprovação', 'Um pedido de compra está preso em aprovação e o aprovador já saiu da empresa.', 'Alçada de aprovação transferida para o novo gestor e pedido liberado.', ['medio', 'media']],
  ],
  impressora: [
    ['Impressora do 2º andar não imprime', 'A impressora do 2º andar aparece offline para todos do setor.', 'Impressora tinha perdido o IP fixo; reservado no DHCP e fila republicada.', ['medio', 'media']],
    ['Digitalização para e-mail não funciona', 'Ao digitalizar para e-mail, a multifuncional mostra erro de autenticação SMTP.', 'Senha da conta de serviço do scanner atualizada no equipamento.', ['baixo', 'media']],
    ['Papel atolando na impressora', 'A impressora da Recepção atola papel em todas as impressões.', 'Rolete de tração substituído pela assistência técnica.', ['baixo', 'baixa']],
  ],
  hardware: [
    ['Notebook não liga', 'Meu notebook não liga nem com o carregador conectado.', 'Fonte com defeito substituída; equipamento testado e entregue.', ['medio', 'alta']],
    ['Monitor piscando', 'O monitor externo fica piscando e desligando sozinho.', 'Cabo HDMI substituído; problema não voltou a ocorrer.', ['baixo', 'baixa']],
    ['Computador muito lento', 'O computador demora muito para abrir qualquer programa.', 'HD substituído por SSD e perfil migrado. Tempo de inicialização caiu de 4 min para 30 s.', ['baixo', 'media']],
    ['Teclado com teclas falhando', 'Algumas teclas do teclado não funcionam.', 'Teclado substituído por um novo do estoque.', ['baixo', 'baixa']],
  ],
  software: [
    ['Instalar Power BI Desktop', 'Preciso do Power BI Desktop instalado para montar relatórios.', 'Software instalado via portal da empresa (Intune).', ['baixo', 'baixa']],
    ['Instalar leitor de certificado digital', 'Preciso usar o certificado A3 para assinar documentos.', 'Driver do token e assinador instalados e certificado testado.', ['medio', 'media']],
    ['Atualizar navegador', 'O sistema do banco pede uma versão mais nova do navegador.', 'Navegador atualizado para a versão corporativa homologada.', ['baixo', 'baixa']],
  ],
  rede: [
    ['Sem internet no setor Comercial', 'Todo o setor Comercial está sem internet desde as 9h.', 'Switch do rack do 3º andar reiniciado após travamento; porta de uplink substituída.', ['alto', 'alta']],
    ['Wi-Fi caindo na sala de reunião', 'O Wi-Fi da sala de reuniões cai a cada poucos minutos.', 'Canal do access point alterado para evitar interferência e firmware atualizado.', ['medio', 'media']],
    ['Lentidão para acessar servidor de arquivos', 'Abrir arquivos da rede está muito lento.', 'Placa de rede do servidor estava negociando a 100 Mbps; ajustada para 1 Gbps.', ['medio', 'media']],
  ],
  vpn: [
    ['VPN não conecta em home office', 'Não consigo conectar a VPN de casa, aparece erro de tempo esgotado.', 'Cliente VPN atualizado e perfil reimportado. Conexão testada com o usuário.', ['medio', 'alta']],
    ['VPN desconecta toda hora', 'A VPN cai a cada 10 minutos e perco o acesso ao ERP.', 'MTU ajustado no perfil e roteador doméstico orientado a desativar SIP ALG.', ['medio', 'media']],
  ],
  seguranca: [
    ['Recebi e-mail suspeito pedindo senha', 'Recebi um e-mail dizendo ser do banco pedindo para confirmar minha senha. Não cliquei.', 'Mensagem analisada (phishing), remetente bloqueado e e-mail removido das caixas de toda a empresa.', ['medio', 'alta']],
    ['Cliquei em link suspeito', 'Cliquei em um link de um e-mail estranho e abriu uma página de login.', 'Senha redefinida, sessões revogadas, varredura completa no equipamento sem ameaças.', ['alto', 'alta']],
  ],
  equipamento: [
    ['Solicitação de notebook para novo colaborador', 'Novo colaborador do Comercial começa dia 10 e precisa de notebook configurado.', 'Notebook preparado com imagem padrão e entregue com termo de responsabilidade.', ['baixo', 'media']],
    ['Solicitar headset', 'Preciso de um headset para as ligações com clientes.', 'Headset USB entregue e registrado no inventário.', ['baixo', 'baixa']],
    ['Segundo monitor', 'Gostaria de um segundo monitor para trabalhar com planilhas.', 'Monitor de 24" entregue e configurado.', ['baixo', 'baixa']],
  ],
};

const STAFF_COMMENTS = [
  'Olá! Recebi seu chamado e já estou analisando.',
  'Consegue me informar o nome do computador (etiqueta de patrimônio)?',
  'Fiz um ajuste remoto. Pode testar novamente, por favor?',
  'Estou verificando com o fornecedor e retorno em seguida.',
];
const REQUESTER_COMMENTS = [
  'Obrigado, aguardo retorno.',
  'Testei agora e continua o mesmo problema.',
  'A etiqueta é PAT-0' + '4471.',
  'Funcionou, muito obrigado!',
];
const INTERNAL_NOTES = [
  'Mesmo problema relatado por outros usuários do setor; verificar se é incidente maior.',
  'Aberto chamado no fornecedor (protocolo fictício DEMO-2291).',
  'Usuário prefere contato pelo Teams.',
];

const KB = [
  {
    cat: 'senha', title: 'Como redefinir sua senha pelo autoatendimento',
    summary: 'Troque ou desbloqueie a senha de rede sem abrir chamado.',
    tags: 'senha, bloqueio, conta, autoatendimento, expirada',
    body: `Se a sua senha expirou ou a conta foi bloqueada, você mesmo pode resolver em poucos minutos.

1. Em qualquer navegador, acesse o portal de senhas (endereço fictício: senha.demo.local).
2. Informe seu e-mail corporativo e confirme o código enviado ao celular cadastrado.
3. Crie uma senha com pelo menos 12 caracteres, misturando letras, números e símbolos.
4. Aguarde 5 minutos e faça login no computador com a nova senha.

Dica: no notebook fora da empresa, conecte a VPN antes de trocar a senha para que o Windows atualize a credencial.

Se o celular cadastrado não estiver com você, abra um chamado na categoria "Senha e bloqueio de conta".`,
  },
  {
    cat: 'senha', title: 'Reconfigurar o autenticador (MFA) após trocar de celular',
    summary: 'Passo a passo para registrar o novo aparelho no MFA.',
    tags: 'mfa, autenticador, celular, código, dois fatores',
    body: `Ao trocar de celular, o aplicativo autenticador não é transferido automaticamente.

1. Se ainda tiver o aparelho antigo, entre em "Minha conta > Informações de segurança" e adicione o novo método.
2. No celular novo, instale o aplicativo autenticador e leia o QR Code exibido.
3. Teste o novo método e só depois remova o antigo.

Sem o aparelho antigo, abra um chamado: a equipe de Acessos e Segurança vai confirmar sua identidade e redefinir o MFA.`,
  },
  {
    cat: 'vpn', title: 'VPN não conecta: verificações rápidas',
    summary: 'Resolva os erros mais comuns da VPN em home office.',
    tags: 'vpn, home office, acesso remoto, conexão, tempo esgotado',
    body: `Antes de abrir chamado, confira:

1. Sua internet está funcionando? Abra um site qualquer.
2. O relógio do computador está certo? Diferença de horário impede a conexão.
3. Feche o cliente VPN, abra de novo e tente conectar.
4. Se usar Wi-Fi público (hotel, aeroporto), a VPN pode ser bloqueada; tente o roteamento do celular.
5. Reinicie o roteador de casa se a VPN cair com frequência.

Se aparecer "tempo esgotado" mesmo assim, abra chamado na categoria "VPN e acesso remoto" e informe a mensagem exata de erro.`,
  },
  {
    cat: 'email', title: 'Outlook não sincroniza: recriar o perfil',
    summary: 'Quando os e-mails aparecem no webmail mas não no Outlook.',
    tags: 'outlook, email, sincronizar, perfil, ost',
    body: `1. Feche o Outlook.
2. Abra o Painel de Controle > Email > Mostrar perfis.
3. Clique em Adicionar, dê um nome (ex.: Novo) e entre com seu e-mail corporativo.
4. Marque "Sempre usar este perfil" e selecione o novo.
5. Abra o Outlook e aguarde a sincronização (pode levar alguns minutos).

Seus e-mails ficam no servidor, então nada é perdido.`,
  },
  {
    cat: 'email', title: 'Caixa de correio cheia: como liberar espaço',
    summary: 'Arquivamento online e limpeza de itens grandes.',
    tags: 'email, caixa cheia, cota, arquivamento, espaço',
    body: `1. No Outlook, vá em Arquivo > Ferramentas > Limpeza da caixa de correio.
2. Localize itens maiores que 5 MB e exclua ou salve os anexos no OneDrive.
3. Esvazie a pasta Itens Excluídos.
4. Use a pasta "Arquivo Morto Online" para mensagens antigas que precisa manter.

Se a caixa continuar acima de 95%, abra chamado e a equipe habilita o arquivamento automático.`,
  },
  {
    cat: 'impressora', title: 'Impressora aparece offline',
    summary: 'O que verificar quando a impressora não responde.',
    tags: 'impressora, offline, imprimir, fila',
    body: `1. Confira se a impressora está ligada e sem mensagem de erro no visor.
2. No Windows, abra Configurações > Impressoras, selecione a impressora e clique em "Abrir fila". Cancele trabalhos travados.
3. Remova e adicione novamente a impressora pelo portal da empresa.

Se todas as pessoas do setor não conseguem imprimir, abra chamado com prioridade de impacto "médio".`,
  },
  {
    cat: 'seguranca', title: 'Recebi um e-mail suspeito. O que fazer?',
    summary: 'Como identificar e reportar phishing.',
    tags: 'phishing, segurança, email suspeito, golpe, link',
    body: `Sinais de golpe: urgência ("sua conta será bloqueada hoje"), remetente estranho, erros de português e links que não levam ao site oficial.

O que fazer:
1. Não clique em links nem abra anexos.
2. Use o botão "Reportar mensagem" no Outlook.
3. Se você já clicou ou digitou a senha, abra chamado IMEDIATAMENTE na categoria "Phishing e segurança" com impacto alto. Quanto antes a senha for trocada, menor o risco.`,
  },
  {
    cat: 'rede', title: 'Wi-Fi corporativo: como conectar e resolver quedas',
    summary: 'Conexão à rede sem fio e boas práticas.',
    tags: 'wifi, wi-fi, rede, internet, queda, sem fio',
    body: `1. Conecte-se à rede corporativa usando seu usuário e senha de rede.
2. Se a conexão cair, clique em "Esquecer rede" e conecte novamente.
3. Visitantes devem usar a rede de convidados, nunca a corporativa.

Quedas em uma sala específica podem ser interferência: informe no chamado a sala e o horário.`,
  },
  {
    cat: 'software', title: 'Instalar programas pelo Portal da Empresa',
    summary: 'Instale softwares homologados sem precisar de técnico.',
    tags: 'software, instalar, programa, portal, intune',
    body: `1. Abra o aplicativo "Portal da Empresa" no menu Iniciar.
2. Pesquise o programa (ex.: Power BI, 7-Zip, leitor de PDF).
3. Clique em Instalar e aguarde.

Programas fora do catálogo precisam de chamado do tipo requisição, com justificativa e aprovação do gestor.`,
  },
  {
    cat: 'erp', title: 'NF-e rejeitada por duplicidade (539)',
    summary: 'Procedimento para notas já autorizadas na SEFAZ.',
    tags: 'erp, nota fiscal, nfe, rejeição, 539, duplicidade, faturamento',
    body: `A rejeição 539 indica que a nota já foi autorizada, mas o ERP não recebeu o retorno.

1. No ERP, abra o monitor de NF-e e use "Consultar situação na SEFAZ".
2. Se a consulta retornar autorizada, o status será atualizado automaticamente.
3. Não gere uma nova nota com o mesmo número.

Se a consulta falhar, abra chamado em "ERP" com impacto alto quando o faturamento estiver parado.`,
  },
  {
    cat: 'hardware', title: 'Computador lento: o que fazer antes de abrir chamado',
    summary: 'Verificações simples que resolvem boa parte dos casos.',
    tags: 'lento, lentidão, computador, desempenho, travando',
    body: `1. Reinicie o computador (desligar a tampa não basta).
2. Feche abas e programas que não está usando.
3. Verifique se há atualizações pendentes e deixe instalar.
4. Libere espaço em disco se estiver acima de 90%.

Se continuar lento, abra chamado informando a etiqueta de patrimônio do equipamento.`,
  },
  {
    cat: 'equipamento', title: 'Como solicitar equipamentos de TI',
    summary: 'Prazos e informações necessárias para pedidos de equipamentos.',
    tags: 'equipamento, notebook, monitor, headset, solicitar, novo colaborador',
    body: `Pedidos de equipamento são requisições (não incidentes) e seguem prazo de SLA de prioridade baixa.

Informe no chamado:
- Nome do colaborador e setor;
- Data em que o equipamento é necessário;
- Justificativa e aprovação do gestor.

Para novos colaboradores, abra o chamado com pelo menos 5 dias úteis de antecedência.`,
  },
];

/** Popula o banco com a base demonstrativa. Não faz nada se já existirem usuários. */
export async function seedDemo(db, { now = new Date(), tickets: ticketCount = 260, force = false } = {}) {
  const { rows: existing } = await db.query('SELECT COUNT(*)::int AS n FROM users');
  if (existing[0].n > 0 && !force) return { seeded: false };
  if (force) {
    await db.exec(`TRUNCATE notifications, ticket_events, attachments, comments, kb_articles, tickets,
      team_members, categories, users, teams, sla_policies, app_meta RESTART IDENTITY CASCADE;
      ALTER SEQUENCE ticket_number_seq RESTART WITH 1000;`);
  }
  const rand = rng(20261127);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const nowMs = new Date(now).getTime();
  const MIN = 60_000;
  const pwd = hashPassword(DEMO_PASSWORD);

  // SLA
  for (const [priority, p] of Object.entries(DEFAULT_SLA)) {
    await db.query('INSERT INTO sla_policies (priority, response_minutes, resolution_minutes, warn_percent) VALUES ($1,$2,$3,$4)',
      [priority, p.response_minutes, p.resolution_minutes, p.warn_percent]);
  }

  // filas
  const teamId = {};
  for (const t of TEAMS) {
    const { rows } = await db.query('INSERT INTO teams (name, description, is_demo) VALUES ($1,$2,TRUE) RETURNING id', [t.name, t.description]);
    teamId[t.key] = rows[0].id;
  }
  for (const t of TEAMS) {
    if (t.escalate) await db.query('UPDATE teams SET escalation_team_id = $1 WHERE id = $2', [teamId[t.escalate], teamId[t.key]]);
  }

  // categorias
  const catId = {};
  for (const c of CATEGORIES) {
    const { rows } = await db.query(
      'INSERT INTO categories (name, default_team_id, ticket_type, is_demo) VALUES ($1,$2,$3,TRUE) RETURNING id',
      [c.name, teamId[c.team], c.type]);
    catId[c.key] = rows[0].id;
  }

  // equipe técnica
  const staff = [];
  for (const s of STAFF) {
    const { rows } = await db.query(
      `INSERT INTO users (name, email, password_hash, role, department, phone, is_demo, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7) RETURNING id`,
      [s.name, `${s.email}@${DEMO_DOMAIN}`, pwd, s.role, s.department, '(00) 0000-0000', new Date(nowMs - 200 * 86400_000)]);
    const id = rows[0].id;
    for (const tk of s.teams) await db.query('INSERT INTO team_members (team_id, user_id) VALUES ($1,$2)', [teamId[tk], id]);
    staff.push({ ...s, id });
  }
  const membersOf = (tk) => staff.filter((s) => s.teams.includes(tk) && s.role === 'tecnico');

  // solicitantes (o primeiro é a conta de login rápido "solicitante@")
  const requesters = [];
  for (let i = 0; i < REQUESTER_NAMES.length; i++) {
    const [name, department] = REQUESTER_NAMES[i];
    const slug = i === 0 ? 'solicitante'
      : name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(' ').filter((_, j, a) => j === 0 || j === a.length - 1).join('.');
    const { rows } = await db.query(
      `INSERT INTO users (name, email, password_hash, role, department, phone, is_demo, created_at)
       VALUES ($1,$2,$3,'solicitante',$4,$5,TRUE,$6) RETURNING id`,
      [name, `${slug}@${DEMO_DOMAIN}`, pwd, department, `(00) 9${String(1000 + i * 37).padStart(4, '0')}-0000`, new Date(nowMs - 180 * 86400_000)]);
    requesters.push({ id: rows[0].id, name, weight: i === 0 ? 3 : 1 + Math.floor(rand() * 3) });
  }
  const weighted = requesters.flatMap((r) => Array(r.weight).fill(r));

  const catKeys = Object.keys(TEMPLATES);
  const catWeights = { senha: 5, acesso: 3, email: 5, erp: 4, impressora: 3, hardware: 4, software: 3, rede: 2, vpn: 3, seguranca: 1, equipamento: 2 };
  const catPool = catKeys.flatMap((k) => Array(catWeights[k]).fill(k));
  const policies = DEFAULT_SLA;

  const insertEvent = (tid, actor, kind, data, at) => db.query(
    'INSERT INTO ticket_events (ticket_id, actor_id, kind, data, created_at) VALUES ($1,$2,$3,$4,$5)',
    [tid, actor, kind, JSON.stringify(data), new Date(at)]);
  const insertComment = (tid, author, body, internal, at) => db.query(
    'INSERT INTO comments (ticket_id, author_id, body, internal, created_at) VALUES ($1,$2,$3,$4,$5)',
    [tid, author, body, internal, new Date(at)]);

  // chamados distribuídos nos últimos 90 dias, com mais volume em dias úteis e horário comercial
  const created = [];
  for (let i = 0; i < ticketCount; i++) {
    let at;
    do {
      const dayBack = Math.floor(Math.pow(rand(), 1.25) * 90);
      const d = new Date(nowMs - dayBack * 86400_000);
      d.setHours(8 + Math.floor(rand() * 10), Math.floor(rand() * 60), 0, 0);
      at = d.getTime();
      const wd = d.getDay();
      if ((wd === 0 || wd === 6) && rand() < 0.85) at = null;
    } while (!at || at > nowMs - 20 * MIN);
    created.push(at);
  }
  created.sort((a, b) => a - b);

  let ticketsInserted = 0;
  for (const at of created) {
    const catKey = pick(catPool);
    const cat = CATEGORIES.find((c) => c.key === catKey);
    const [title, description, solution, [baseImpact, baseUrgency]] = pick(TEMPLATES[catKey]);
    // pequena variação de impacto/urgência em relação ao típico
    const impact = rand() < 0.15 ? pick(['alto', 'medio', 'baixo']) : baseImpact;
    const urgency = rand() < 0.15 ? pick(['alta', 'media', 'baixa']) : baseUrgency;
    const priority = priorityFrom(impact, urgency);
    const policy = policies[priority];
    const requester = pick(weighted);
    const team = cat.team;
    const techs = membersOf(team);
    const tech = pick(techs.length ? techs : staff.filter((s) => s.role === 'tecnico'));
    const due = dueDates(at, policy);
    const ageMin = (nowMs - at) / MIN;

    // ciclo de vida simulado
    const responseBreach = rand() < 0.07;
    const responseMin = responseBreach
      ? policy.response_minutes * (1.1 + rand() * 1.5)
      : policy.response_minutes * (0.1 + rand() * 0.8);
    const resolutionBreach = rand() < 0.11;
    const resolutionMin = resolutionBreach
      ? policy.resolution_minutes * (1.05 + rand() * 0.9)
      : policy.resolution_minutes * (0.08 + rand() * 0.8);
    const waits = rand() < 0.25; // passou por "aguardando solicitante"
    const pausedMin = waits ? Math.round(resolutionMin * (0.1 + rand() * 0.3)) : 0;
    const totalMin = resolutionMin + pausedMin;

    let status;
    let firstResponse = null;
    let resolved = null;
    let closed = null;
    let pausedSince = null;
    let pausedMinutes = 0;
    let assignee = null;
    let escalation = 0;
    const isCancelled = rand() < 0.03;
    // parte dos chamados dos últimos dias continua na fila (backlog real)
    const stillOpen = ageMin < 7 * 1440 && rand() < (ageMin > policy.resolution_minutes ? 0.18 : 0.7);

    if (ageMin > responseMin) firstResponse = at + responseMin * MIN;
    if (isCancelled && ageMin > 60) {
      status = 'cancelado';
      closed = at + Math.min(ageMin, 120) * MIN;
    } else if (ageMin > totalMin && !stillOpen) {
      resolved = at + totalMin * MIN;
      pausedMinutes = pausedMin;
      const closeAfter = (1 + rand() * 2) * 86400_000;
      status = nowMs - resolved > closeAfter ? 'fechado' : 'resolvido';
      if (status === 'fechado') closed = resolved + closeAfter;
      assignee = tech.id;
    } else {
      // ainda em aberto
      if (!firstResponse) {
        status = 'novo';
        assignee = rand() < 0.3 ? tech.id : null;
      } else if (waits && rand() < 0.5) {
        status = 'aguardando_solicitante';
        pausedSince = Math.max(firstResponse, nowMs - (30 + rand() * 600) * MIN);
        assignee = tech.id;
      } else {
        status = 'em_atendimento';
        assignee = tech.id;
      }
    }
    if (!firstResponse && status !== 'novo') firstResponse = at + Math.min(responseMin, Math.max(1, ageMin - 1)) * MIN;

    const effectiveDue = due.resolution_due_at.getTime() + pausedMinutes * MIN;
    const resolutionBreached = resolved ? resolved > effectiveDue : (!pausedSince && nowMs > effectiveDue && !closed);
    const responseBreached = firstResponse ? firstResponse > due.response_due_at.getTime() : nowMs > due.response_due_at.getTime();
    let teamKey = team;
    if (resolutionBreached) {
      escalation = 1;
      if (['critica', 'alta'].includes(priority) && TEAMS.find((t) => t.key === team).escalate) {
        teamKey = TEAMS.find((t) => t.key === team).escalate;
      }
    }
    const elapsedPct = (nowMs - at - pausedMinutes * MIN) / (policy.resolution_minutes * MIN) * 100;
    const warned = resolutionBreached || (!resolved && elapsedPct >= policy.warn_percent);
    const satisfaction = resolved && rand() < 0.62
      ? (resolutionBreached ? pick([2, 3, 3, 4, 4, 5]) : pick([3, 4, 4, 5, 5, 5, 5]))
      : null;
    const lastTs = Math.max(at, firstResponse || 0, resolved || 0, closed || 0, pausedSince || 0);

    const { rows } = await db.query(
      `INSERT INTO tickets (title, description, type, status, impact, urgency, priority, requester_id, assignee_id,
         team_id, category_id, channel, created_at, updated_at, first_response_at, resolved_at, closed_at,
         response_due_at, resolution_due_at, paused_since, paused_minutes, sla_warned, response_breached,
         resolution_breached, escalation_level, solution, satisfaction, satisfaction_comment, is_demo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,TRUE)
       RETURNING id, number`,
      [title, description, cat.type, status, impact, urgency, priority, requester.id, assignee,
        teamId[teamKey], catId[catKey], pick(['portal', 'portal', 'portal', 'email', 'telefone']),
        new Date(at), new Date(lastTs), firstResponse && new Date(firstResponse), resolved && new Date(resolved),
        closed && new Date(closed), due.response_due_at, due.resolution_due_at, pausedSince && new Date(pausedSince),
        pausedMinutes, warned, responseBreached, resolutionBreached, escalation,
        resolved ? solution : null, satisfaction,
        satisfaction && satisfaction >= 4 && rand() < 0.4 ? pick(['Atendimento rápido, obrigado!', 'Resolveu de primeira.', 'Muito atencioso.']) : null],
    );
    const tid = rows[0].id;
    ticketsInserted++;

    // linha do tempo
    await insertEvent(tid, requester.id, 'aberto', { priority, impact, urgency }, at);
    if (assignee && firstResponse) {
      await insertEvent(tid, assignee, 'atribuido', { to: staff.find((s) => s.id === assignee).name, to_id: assignee }, firstResponse);
      await insertEvent(tid, assignee, 'status', { from: 'novo', to: 'em_atendimento' }, firstResponse);
      await insertComment(tid, assignee, STAFF_COMMENTS[0], false, firstResponse);
    }
    if (firstResponse && rand() < 0.35) {
      await insertComment(tid, assignee || tech.id, pick(INTERNAL_NOTES), true, firstResponse + 10 * MIN);
    }
    if (waits && firstResponse) {
      const askAt = firstResponse + 15 * MIN;
      await insertComment(tid, assignee || tech.id, STAFF_COMMENTS[1], false, askAt);
      await insertEvent(tid, assignee || tech.id, 'status', { from: 'em_atendimento', to: 'aguardando_solicitante' }, askAt);
      if (status !== 'aguardando_solicitante') {
        const replyAt = askAt + pausedMin * MIN;
        await insertComment(tid, requester.id, REQUESTER_COMMENTS[2], false, Math.min(replyAt, nowMs));
        await insertEvent(tid, requester.id, 'status', { from: 'aguardando_solicitante', to: 'em_atendimento', by: 'resposta do solicitante' }, Math.min(replyAt, nowMs));
      }
    }
    if (responseBreached && !firstResponse) {
      await insertEvent(tid, null, 'sla_resposta_violado', {}, due.response_due_at.getTime());
    }
    if (warned) {
      const warnAt = at + (policy.resolution_minutes * policy.warn_percent / 100 + pausedMinutes) * MIN;
      if (warnAt < nowMs) await insertEvent(tid, null, 'sla_alerta', {}, warnAt);
    }
    if (resolutionBreached) {
      await insertEvent(tid, null, 'escalonado', {
        level: 1, to_team: teamKey !== team ? TEAMS.find((t) => t.key === teamKey).name : null,
        reason: 'SLA de solução violado', mode: 'automatico',
      }, effectiveDue);
    }
    if (resolved) {
      await insertComment(tid, assignee, `Solução aplicada: ${solution}`, false, resolved);
      await insertEvent(tid, assignee, 'status', { from: 'em_atendimento', to: 'resolvido' }, resolved);
      if (satisfaction) await insertEvent(tid, requester.id, 'avaliado', { rating: satisfaction }, resolved + 3 * 3600_000);
      if (closed) await insertEvent(tid, null, 'status', { from: 'resolvido', to: 'fechado', by: 'fechamento automático' }, closed);
    }
    if (status === 'cancelado') {
      await insertEvent(tid, requester.id, 'status', { from: 'novo', to: 'cancelado', by: 'solicitante' }, closed);
    }
  }

  // alguns chamados abertos agora, para o painel mostrar alertas reais de vencimento
  const live = [
    { cat: 'rede', title: 'Link principal de internet instável na matriz', impact: 'alto', urgency: 'alta', minutesAgo: 200, req: 7 },
    { cat: 'erp', title: 'ERP fora do ar para o Faturamento', impact: 'alto', urgency: 'media', minutesAgo: 400, req: 4 },
    { cat: 'email', title: 'Não consigo enviar e-mails com anexo', impact: 'medio', urgency: 'media', minutesAgo: 1150, req: 0 },
    { cat: 'vpn', title: 'VPN pedindo certificado inválido', impact: 'medio', urgency: 'alta', minutesAgo: 25, req: 0 },
  ];
  for (const l of live) {
    const cat = CATEGORIES.find((c) => c.key === l.cat);
    const priority = priorityFrom(l.impact, l.urgency);
    const at = nowMs - l.minutesAgo * MIN;
    const due = dueDates(at, policies[priority]);
    const tech = membersOf(cat.team)[0];
    const responded = l.minutesAgo > policies[priority].response_minutes / 2;
    const { rows } = await db.query(
      `INSERT INTO tickets (title, description, type, status, impact, urgency, priority, requester_id, assignee_id, team_id,
         category_id, created_at, updated_at, first_response_at, response_due_at, resolution_due_at, sla_warned, is_demo)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12,$13,$14,$15,FALSE,TRUE) RETURNING id`,
      [l.title, `${l.title}. Chamado demonstrativo para ilustrar o alerta de vencimento de SLA.`, cat.type,
        responded ? 'em_atendimento' : 'novo', l.impact, l.urgency, priority, requesters[l.req].id,
        responded ? tech.id : null, teamId[cat.team], catId[cat.key], new Date(at),
        responded ? new Date(at + 5 * MIN) : null, due.response_due_at, due.resolution_due_at]);
    await insertEvent(rows[0].id, requesters[l.req].id, 'aberto', { priority, impact: l.impact, urgency: l.urgency }, at);
    if (responded) {
      await insertEvent(rows[0].id, tech.id, 'atribuido', { to: tech.name, to_id: tech.id }, at + 5 * MIN);
      await insertComment(rows[0].id, tech.id, STAFF_COMMENTS[2], false, at + 5 * MIN);
    }
    ticketsInserted++;
  }

  // base de conhecimento
  const authors = staff.filter((s) => s.role === 'tecnico');
  for (const [i, a] of KB.entries()) {
    const views = 20 + Math.floor(rand() * 400);
    await db.query(
      `INSERT INTO kb_articles (title, summary, body, category_id, tags, author_id, views, helpful_yes, helpful_no,
         created_at, updated_at, is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,TRUE)`,
      [a.title, a.summary, a.body, catId[a.cat], a.tags, pick(authors).id, views,
        Math.floor(views * (0.2 + rand() * 0.2)), Math.floor(views * rand() * 0.05),
        new Date(nowMs - (120 - i * 7) * 86400_000)]);
  }

  // notificações iniciais
  const { rows: risky } = await db.query(
    "SELECT id, number, title, assignee_id, team_id FROM tickets WHERE status IN ('novo','em_atendimento') ORDER BY created_at DESC LIMIT 6");
  for (const t of risky) {
    const targets = [t.assignee_id, staff[0].id, staff[1].id].filter(Boolean);
    for (const uid of new Set(targets)) {
      await db.query("INSERT INTO notifications (user_id, ticket_id, kind, message) VALUES ($1,$2,'novo_chamado',$3)",
        [uid, t.id, `HD-${t.number} · ${t.title}`]);
    }
  }

  await db.query("INSERT INTO app_meta (key, value) VALUES ('demo_seeded_at', $1) ON CONFLICT (key) DO UPDATE SET value = $1",
    [new Date(now).toISOString()]);
  return { seeded: true, tickets: ticketsInserted, users: STAFF.length + REQUESTER_NAMES.length, articles: KB.length };
}
