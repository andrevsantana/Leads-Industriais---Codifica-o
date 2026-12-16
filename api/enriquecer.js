export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });

  const { cnpj, razao_social, nome_fantasia, cidade, socio } = req.body || {};
  const cnpjLimpo = String(cnpj || '').replace(/\D/g, '');
  const nomeBusca = nome_fantasia || razao_social || '';

  if (!cnpjLimpo && !nomeBusca) {
    return res.status(400).json({ error: 'Informe o CNPJ ou nome da empresa.' });
  }

  try {
    const queryContato = encodeURIComponent(`${nomeBusca} ${cidade || ''} whatsapp contato email`);
    const queryLinkedin = encodeURIComponent(`site:linkedin.com ${nomeBusca} ${socio || ''}`);

    const urlBrasilApi = 'https://brasilapi.com.br' + cnpjLimpo;
    const urlJinaContato = 'https://jina.ai' + queryContato;
    const urlJinaLinkedin = 'https://jina.ai' + queryLinkedin;

    const [resRfb, resWeb, resLinkedin] = await Promise.allSettled([
      cnpjLimpo
        ? fetch(urlBrasilApi).then(r => (r.ok ? r.json() : {}))
        : Promise.resolve({}),
      fetch(urlJinaContato).then(r => r.text()),
      fetch(urlJinaLinkedin).then(r => r.text())
    ]);

    const rfb = resRfb.status === 'fulfilled' ? resRfb.value : {};
    const textoWeb = resWeb.status === 'fulfilled' ? resWeb.value : '';
    const textoLinkedin = resLinkedin.status === 'fulfilled' ? resLinkedin.value : '';
    const tudo = `${textoWeb}\n${textoLinkedin}`;

    const emailsMatch = tudo.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    const emails = [...new Set(emailsMatch.map(e => e.toLowerCase()))].filter(
      e => !e.endsWith('.png') && !e.endsWith('.jpg') && !e.includes('duckduckgo') && !e.includes('example')
    );
    if (rfb.email && !emails.includes(rfb.email.toLowerCase())) {
      emails.unshift(rfb.email.toLowerCase());
    }

    const whatsapp_links = [...new Set(tudo.match(/https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send\?phone=)[0-9]+/gi) || [])];
    const telefones_web = [...new Set(textoWeb.match(/\(?[1-9]{2}\)?\s?9?[0-9]{4}-?[0-9]{4}/g) || [])];
    const telefones_rfb = [rfb.ddd_telefone_1, rfb.ddd_telefone_2].filter(Boolean);

    const linkedins = [...new Set(tudo.match(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in)\/[a-zA-Z0-9\-_%.]+/gi) || [])];

    const endereco = rfb.logradouro
      ? `${rfb.descricao_tipo_de_logradouro || ''} ${rfb.logradouro}, ${rfb.numero || 'S/N'} - ${rfb.bairro || ''}, ${rfb.municipio || ''}/${rfb.uf || ''} - CEP: ${rfb.cep || ''}`.trim()
      : '';

    const socios = Array.isArray(rfb.qsa)
      ? rfb.qsa.map(s => `${s.nome_socio}${s.qualificacao_socio ? ` (${s.qualificacao_socio})` : ''}`)
      : [];

    return res.status(200).json({
      cnpj: rfb.cnpj || cnpjLimpo,
      razao_social: rfb.razao_social || razao_social || '',
      nome_fantasia: rfb.nome_fantasia || nome_fantasia || '',
      situacao: rfb.descricao_situacao_cadastral || 'ATIVA',
      cnae: rfb.cnae_fiscal_descricao || '',
      capital_social: rfb.capital_social || 0,
      endereco,
      socios,
      emails,
      whatsapp_links,
      telefones_web,
      telefones_rfb,
      linkedins
    });
  } catch (error) {
    return res.status(500).json({ error: 'Erro ao processar scraping na Vercel', details: error.message });
  }
}
