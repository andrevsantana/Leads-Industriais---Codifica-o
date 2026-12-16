const CNAES = {
  'Indústrias Químicas': ['2011800', '2012600', '2019399', '2029100', '2099199'],
  'Produtos de Limpeza e Saneantes': ['2061400', '2062200', '2052500'],
  'Alimentos (Geral e Processados)': ['1091101', '1092900', '1093701', '1099699'],
  'Sorvetes e Gelados': ['1053800'],
  'Molhos Envasados e Condimentos': ['1095300'],
  'Tapiocas e Derivados de Mandioca': ['1063500', '1099604'],
  'Laticínios (Queijo, Iogurte, Manteiga)': ['1051100', '1052000'],
  'Cerveja Artesanal e Bebidas': ['1113502', '1122401', '1122499'],
  'Frigoríficos e Carnes': ['1011201', '1012101', '1013901'],
  'Cosméticos e Higiene': ['2063100'],
  'Farmacêutico': ['2121101', '2121103'],
  'Outras Indústrias / Fábricas': ['2229399', '2599399', '3299099']
};

function limparDigitos(v) {
  return String(v || '').replace(/\D/g, '');
}

function extrairContatosELinkedin(textoWeb, textoLinkedin, rfb = {}) {
  const tudo = `${textoWeb}\n${textoLinkedin}`;

  const emailsMatch = tudo.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  const emails = [...new Set(emailsMatch.map(e => e.toLowerCase()))].filter(
    e => !e.endsWith('.png') && !e.endsWith('.jpg') && !e.includes('duckduckgo') && !e.includes('example')
  );
  if (rfb.email && !emails.includes(String(rfb.email).toLowerCase())) {
    emails.unshift(String(rfb.email).toLowerCase());
  }

  const whatsappLinks = [...new Set(tudo.match(/https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send\?phone=)[0-9]+/gi) || [])];
  const telefonesWeb = [...new Set(textoWeb.match(/\(?[1-9]{2}\)?\s?9?[0-9]{4}-?[0-9]{4}/g) || [])];
  const telefonesRfb = [rfb.ddd_telefone_1, rfb.ddd_telefone_2].filter(Boolean);
  const telefone = telefonesRfb[0] || telefonesWeb[0] || '';

  const telDigitos = limparDigitos(telefone);
  const wa = whatsappLinks[0] || (telDigitos.length >= 10
    ? `https://wa.me/55${telDigitos.startsWith('55') ? telDigitos.slice(2) : telDigitos}`
    : '');

  const linkedins = [...new Set(tudo.match(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in)\/[a-zA-Z0-9\-_%.]+/gi) || [])];
  const empresaLink = linkedins.find(u => /linkedin\.com\/company\//i.test(u)) || linkedins[0] || '';

  return {
    email: emails[0] || '',
    telefone,
    wa,
    linkedin: empresaLink
  };
}

async function enriquecerLead(baseLead) {
  const nomeBusca = baseLead.nomeFantasia || baseLead.empresa || '';
  const socioPrincipal = (baseLead.responsavel || '').split(';')[0].trim();

  const queryContato = encodeURIComponent(`${nomeBusca} ${baseLead.cidade || ''} whatsapp contato email`);
  const queryLinkedin = encodeURIComponent(`site:linkedin.com/company ${nomeBusca} ${socioPrincipal}`);

  const urlJinaContato = `https://s.jina.ai/${queryContato}`;
  const urlJinaLinkedin = `https://s.jina.ai/${queryLinkedin}`;

  let rfb = {};
  if (baseLead.cnpj && baseLead.cnpj.length === 14) {
    try {
      const respRfb = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${baseLead.cnpj}`, {
        signal: AbortSignal.timeout(8000)
      });
      if (respRfb.ok) rfb = await respRfb.json();
    } catch {}
  }

  const [resWeb, resLinkedin] = await Promise.allSettled([
    fetch(urlJinaContato, { signal: AbortSignal.timeout(10000) }).then(r => (r.ok ? r.text() : '')),
    fetch(urlJinaLinkedin, { signal: AbortSignal.timeout(10000) }).then(r => (r.ok ? r.text() : ''))
  ]);

  const textoWeb = resWeb.status === 'fulfilled' ? resWeb.value : '';
  const textoLinkedin = resLinkedin.status === 'fulfilled' ? resLinkedin.value : '';
  const extra = extrairContatosELinkedin(textoWeb, textoLinkedin, rfb);

  const sociosRfb = Array.isArray(rfb.qsa)
    ? rfb.qsa.map(s => `${s.nome_socio}${s.qualificacao_socio ? ` (${s.qualificacao_socio})` : ''}`).join('; ')
    : '';

  const enderecoRfb = rfb.logradouro
    ? `${rfb.descricao_tipo_de_logradouro || ''} ${rfb.logradouro}, ${rfb.numero || 'S/N'} - ${rfb.bairro || ''}, ${rfb.municipio || ''}/${rfb.uf || ''} - CEP: ${rfb.cep || ''}`.trim()
    : '';

  return {
    ...baseLead,
    empresa: rfb.razao_social || baseLead.empresa,
    razao_social: rfb.razao_social || baseLead.razao_social,
    nomeFantasia: rfb.nome_fantasia || baseLead.nomeFantasia,
    nome_fantasia: rfb.nome_fantasia || baseLead.nome_fantasia,
    situacao: rfb.descricao_situacao_cadastral || baseLead.situacao || 'ATIVA',
    cnae_principal: rfb.cnae_fiscal_descricao || baseLead.cnae_principal || '',
    endereco: enderecoRfb || baseLead.endereco || '',
    responsavel: sociosRfb || baseLead.responsavel || '',
    socios: sociosRfb || baseLead.socios || '',
    telefone: extra.telefone || baseLead.telefone || '',
    email: extra.email || baseLead.email || '',
    wa: extra.wa || baseLead.wa || '',
    linkedin: extra.linkedin || ''
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST', items: [] });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const uf = String(body.uf || '').trim().toUpperCase();
    const cidade = String(body.cidade || '').trim();
    const segmentos = Array.isArray(body.segmentos) ? body.segmentos.filter(Boolean) : [];
    const cnpjDireto = limparDigitos(body.cnpj);
    const nomeDireto = String(body.nome_fantasia || body.razao_social || '').trim();

    let leadsBase = [];

    if (uf && segmentos.length > 0) {
      const mapaUnico = new Map();

      for (const seg of segmentos) {
        const listaCnaes = CNAES[seg] || [];
        for (const cnae of listaCnaes) {
          try {
            const url = `https://minhareceita.org/empresa?uf=${encodeURIComponent(uf)}&cnae_fiscal=${encodeURIComponent(cnae)}&situacao_cadastral=2&limit=30`;
            const resp = await fetch(url, { signal: AbortSignal.timeout(10000) });
            if (!resp.ok) continue;
            const data = await resp.json();
            const lista = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);

            for (const emp of lista) {
              const cnpjLimpo = limparDigitos(emp.cnpj);
              const razao = String(emp.razao_social || '').trim();
              const fantasia = String(emp.nome_fantasia || '').trim();
              const nomeFinal = razao || fantasia;

              if (cnpjLimpo.length !== 14 || !nomeFinal) continue;
              if (cidade && emp.municipio && emp.municipio.toUpperCase() !== cidade.toUpperCase()) continue;

              if (!mapaUnico.has(cnpjLimpo)) {
                const socios = Array.isArray(emp.qsa)
                  ? emp.qsa.map(s => `${s.nome_socio}${s.qualificacao_socio ? ` (${s.qualificacao_socio})` : ''}`).join('; ')
                  : '';

                const endereco = [
                  emp.descricao_tipo_de_logradouro,
                  emp.logradouro,
                  emp.numero ? `nº ${emp.numero}` : '',
                  emp.bairro ? `- ${emp.bairro}` : '',
                  emp.cep ? `CEP: ${emp.cep}` : ''
                ].filter(Boolean).join(' ').trim();

                const telRaw = emp.ddd_telefone_1 || emp.telefone1 || '';
                const telDigitos = limparDigitos(telRaw);
                const waLink = telDigitos.length >= 10
                  ? `https://wa.me/55${telDigitos.startsWith('55') ? telDigitos.slice(2) : telDigitos}`
                  : '';

                mapaUnico.set(cnpjLimpo, {
                  id: cnpjLimpo,
                  cnpj: cnpjLimpo,
                  empresa: nomeFinal,
                  razao_social: razao,
                  nomeFantasia: fantasia,
                  nome_fantasia: fantasia,
                  segmento: seg,
                  cnae_principal: emp.cnae_fiscal_descricao || '',
                  cidade: emp.municipio || cidade || '',
                  municipio: emp.municipio || cidade || '',
                  uf: emp.uf || uf,
                  telefone: telRaw,
                  email: String(emp.email || '').trim().toLowerCase(),
                  responsavel: socios,
                  socios,
                  endereco,
                  situacao: emp.descricao_situacao_cadastral || 'ATIVA',
                  wa: waLink,
                  linkedin: ''
                });
              }
            }
          } catch {}
        }
      }

      leadsBase = Array.from(mapaUnico.values()).slice(0, 15);
    } else if (cnpjDireto || nomeDireto) {
      leadsBase = [{
        id: cnpjDireto || nomeDireto,
        cnpj: cnpjDireto,
        empresa: nomeDireto || cnpjDireto,
        razao_social: String(body.razao_social || nomeDireto || ''),
        nomeFantasia: String(body.nome_fantasia || ''),
        nome_fantasia: String(body.nome_fantasia || ''),
        segmento: String(body.segmento || 'Indústria'),
        cidade: cidade || '',
        municipio: cidade || '',
        uf: uf || '',
        telefone: '',
        email: '',
        responsavel: String(body.socio || ''),
        socios: String(body.socio || ''),
        endereco: '',
        situacao: 'ATIVA',
        wa: '',
        linkedin: ''
      }];
    } else {
      return res.status(400).json({
        ok: false,
        error: 'Informe UF e segmentos ou um CNPJ/nome da empresa.',
        items: []
      });
    }

    const items = [];
    for (const lead of leadsBase) {
      items.push(await enriquecerLead(lead));
    }

    return res.status(200).json({
      ok: true,
      total: items.length,
      items
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: 'Erro ao processar busca/enriquecimento na Vercel',
      details: error.message,
      items: []
    });
  }
}
