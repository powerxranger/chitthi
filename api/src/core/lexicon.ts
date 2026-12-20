/**
 * Curated skill / domain concept lexicon.
 *
 * Used for three things:
 *  - CV parsing: pull recognizable skills out of free text.
 *  - Matching: compare profile skills + interests against a startup's sectors, tags and description.
 *  - Email grounding: show the specific overlap both sides actually share.
 *
 * Keys are lowercased concept ids. Keeping skills and domain concepts in one key space avoids double counting
 * when a profile says "Fintech" and a startup describes "payments".
 */

export interface SkillDef {
  name: string;
  key: string;
  patterns: RegExp[];
}

const s = (name: string, ...patterns: RegExp[]): SkillDef => ({ name, key: name.toLowerCase(), patterns });

export const SKILLS: SkillDef[] = [
  s('Python', /\bpython(?:3)?\b/i),
  s('JavaScript', /\bjavascript\b|\becmascript\b/i),
  s('TypeScript', /\btypescript\b/i),
  s('React', /\breact(?:\.js|js)?\b/i),
  s('Next.js', /\bnext(?:\.js|js)\b/i),
  s('React Native', /\breact\s+native\b/i),
  s('Node.js', /\bnode(?:\.js|js)?\b/i),
  s('Express', /\bexpress(?:\.js|js)?\b/i),
  s('FastAPI', /\bfastapi\b/i),
  s('Django', /\bdjango\b/i),
  s('Flask', /\bflask\b/i),
  s('Spring Boot', /\bspring\s*boot\b/i),
  s('Java', /\bjava\b/i),
  s('Kotlin', /\bkotlin\b/i),
  s('Swift', /\bswift\b/i),
  s('Flutter', /\bflutter\b/i),
  s('Android', /\bandroid\b/i),
  s('iOS', /\bios\b/i),
  s('C++', /(?<![a-z0-9])c\+\+(?![a-z0-9+])/i),
  s('C#', /(?<![a-z0-9])c#(?![a-z0-9#])/i),
  s('Go', /\bgolang\b/, /\bGo\b/),
  s('Rust', /\brust\b/i),
  s('HTML', /\bhtml5?\b/i),
  s('CSS', /\bcss3?\b/i),
  s('Tailwind CSS', /\btailwind(?:\s*css)?\b/i),
  s('PostgreSQL', /\bpostgres(?:ql)?\b/i),
  s('MySQL', /\bmysql\b/i),
  s('SQL', /(?<![a-z])sql\b/i),
  s('NoSQL', /\bnosql\b/i),
  s('MongoDB', /\bmongo(?:db)?\b/i),
  s('Redis', /\bredis\b/i),
  s('Firebase', /\bfirebase\b/i),
  s('Supabase', /\bsupabase\b/i),
  s('GraphQL', /\bgraphql\b/i),
  s('REST APIs', /\brest(?:ful)?\s+apis?\b/i),
  s('gRPC', /\bgrpc\b/i),
  s('Microservices', /\bmicroservices?\b/i),
  s('System Design', /\bsystem design\b/i),
  s('Data Structures', /\bdata structures\b|\bdsa\b/i),
  s('AWS', /\baws\b|\bamazon web services\b/i),
  s('GCP', /\bgcp\b|\bgoogle cloud\b/i),
  s('Azure', /\bazure\b/i),
  s('Docker', /\bdocker\b/i),
  s('Kubernetes', /\bkubernetes\b|\bk8s\b/i),
  s('Terraform', /\bterraform\b/i),
  s('CI/CD', /\bci\/cd\b|\bcicd\b/i),
  s('Linux', /\blinux\b/i),
  s('Git', /\bgit\b|\bgithub\b/i),
  s('Kafka', /\bkafka\b/i),
  s('Apache Spark', /\bapache spark\b|\bspark\b/i),
  s('Airflow', /\bairflow\b/i),
  s('Testing', /\b(?:unit|integration|automated|end-to-end)\s+testing\b|\btest automation\b|\bjest\b|\bpytest\b|\bplaywright\b|\bcypress\b/i),
  s('Machine Learning', /\bmachine learning\b|\bml\b/i),
  s('Deep Learning', /\bdeep learning\b/i),
  s('NLP', /\bnlp\b|\bnatural language processing\b/i),
  s('Computer Vision', /\bcomputer vision\b/i),
  s('LLMs', /\bllms?\b|\blarge language models?\b/i),
  s('RAG', /\brag\b|\bretrieval[- ]augmented generation\b/i),
  s('LangChain', /\blangchain\b/i),
  s('LlamaIndex', /\bllamaindex\b|\bllama[- ]index\b/i),
  s('AI agents', /\bai agents?\b|\bagentic\b|\bautonomous agents?\b/i),
  s('Generative AI', /\bgenerative ai\b|\bgen ?ai\b/i),
  s('Prompt Engineering', /\bprompt engineering\b/i),
  s('Embeddings', /\bembeddings?\b|\bvector (?:databases?|dbs?|search)\b/i),
  s('AI', /(?<![a-z0-9])ai(?![a-z0-9])/i),
  s('Data Analysis', /\bdata analysis\b|\bdata analytics\b/i),
  s('Data Science', /\bdata science\b/i),
  s('Pandas', /\bpandas\b/i),
  s('NumPy', /\bnumpy\b/i),
  s('PyTorch', /\bpytorch\b/i),
  s('TensorFlow', /\btensorflow\b/i),
  s('scikit-learn', /\bscikit[- ]learn\b|\bsklearn\b/i),
  s('Tableau', /\btableau\b/i),
  s('Power BI', /\bpower\s?bi\b/i),
  s('Excel', /\bexcel\b/i),
  s('Figma', /\bfigma\b/i),
  s('Product Design', /\bproduct design\b|\bui\/ux\b|\bux design\b|\buser experience\b/i),
  s('Product Management', /\bproduct management\b|\bproduct manager\b/i),
  s('SEO', /\bseo\b|\bsearch engine optimization\b/i),
];

export interface ConceptDef {
  key: string;
  label: string;
  patterns: RegExp[];
}

const c = (key: string, label: string, ...patterns: RegExp[]): ConceptDef => ({ key, label, patterns });

/** Domain concepts that are not tool skills. Keys can collide with skill keys on purpose (e.g. "fintech"). */
export const DOMAIN_CONCEPTS: ConceptDef[] = [
  c('fintech', 'Fintech',
    /\bfintech\b/i, /\bpayments?\b/i, /\bbanking\b/i, /\bbank\b/i, /\blending\b/i, /\bloans?\b/i, /\bcredit\b/i,
    /\binsurance\b/i, /\binsurtech\b/i, /\binvesting\b/i, /\binvestments?\b/i, /\bwealth\b/i, /\btrading\b/i,
    /\bstocks?\b/i, /\baccounting\b/i, /\bbookkeeping\b/i, /\bbilling\b/i, /\binvoic(?:e|es|ing)\b/i, /\bpayroll\b/i,
    /\bneobank\b/i, /\bfinancial\b/i, /\bcollections?\b/i, /\bdebt recovery\b/i, /\btax(?:es|ation)?\b/i, /\btreasury\b/i,
    /\bmutual funds?\b/i, /\bdigital rupee\b/i, /\bupi\b/i, /\bcard\b/i),
  c('healthcare', 'Healthcare & life sciences',
    /\bhealth(?:care|tech)?\b/i, /\bmedical\b/i, /\bdiagnostics?\b/i, /\bclinical\b/i, /\bpatients?\b/i, /\bhospitals?\b/i,
    /\bpharmacy\b/i, /\btelehealth\b/i, /\btelemedicine\b/i, /\bmental health\b/i, /\bwellness\b/i, /\bfitness\b/i,
    /\bsleep\b/i, /\bbiotech\b/i, /\bbiotechnology\b/i, /\bpharma(?:ceutical)?\b/i, /\bdrug discovery\b/i, /\bgenomics?\b/i,
    /\btherapeutics?\b/i, /\bfertility\b/i, /\bfemtech\b/i, /\bsurgery\b/i, /\bsurgical\b/i, /\bmedicine\b/i, /\bmedicines\b/i),
  c('edtech', 'Edtech',
    /\bedtech\b/i, /\beducation\b/i, /\be-?learning\b/i, /\blearning\b/i, /\bskilling\b/i, /\bupskilling\b/i, /\bcourses?\b/i,
    /\btest prep\b/i, /\btutoring\b/i, /\bschools?\b/i, /\bcolleges?\b/i, /\buniversity\b/i, /\buniversities\b/i, /\bteachers?\b/i),
  c('consumer', 'Consumer & commerce',
    /\bconsumer\b/i, /\bmarketplace\b/i, /\be-?commerce\b/i, /\bquick commerce\b/i, /\bq-commerce\b/i, /\bgrocer(?:y|ies)\b/i,
    /\bretail(?:ers?)?\b/i, /\bfashion\b/i, /\bapparel\b/i, /\bbeauty\b/i, /\bcosmetics\b/i, /\bfmcg\b/i, /\bfood\b/i,
    /\bbeverage\b/i, /\bd2c\b/i, /\bjewel(?:le|le)?ry\b/i, /\bfurniture\b/i, /\bhome decor\b/i, /\btravel\b/i, /\bgaming\b/i,
    /\bmedia\b/i, /\bcreators?\b/i, /\bcreator economy\b/i, /\bcontent\b/i, /\bsocial\b/i, /\bcommunity\b/i, /\bdating\b/i,
    /\brestaurants?\b/i, /\bwedding\b/i, /\bpets?\b/i, /\bdelivery\b/i, /\bfood delivery\b/i),
  c('logistics', 'Logistics & supply chain',
    /\blogistics\b/i, /\bsupply chain\b/i, /\bwarehous(?:e|es|ing)\b/i, /\bfreight\b/i, /\bprocurement\b/i, /\binventory\b/i,
    /\bshipping\b/i, /\bcustoms\b/i, /\btrucking\b/i, /\bcouriers?\b/i, /\bfleets?\b/i, /\blast[- ]mile\b/i, /\bmobility\b/i,
    /\btransportation\b/i, /\broute\b/i, /\bcarriers?\b/i, /\bdrones?\b/i),
  c('climate', 'Climate & energy',
    /\bclimate(?:tech)?\b/i, /\bsustainab(?:le|ility)\b/i, /\brenewable\b/i, /\bsolar\b/i, /\benergy\b/i, /\bbatter(?:y|ies)\b/i,
    /\bbattery swapping\b/i, /\belectric vehicles?\b/i, /\bev\b/i, /\bevs\b/i, /\bev charging\b/i, /\bcharging\b/i, /\bcarbon\b/i,
    /\bemissions?\b/i, /\bagriculture\b/i, /\bagritech\b/i, /\bfarm(?:ing|ers?)\b/i, /\bcrops?\b/i, /\bwater\b/i,
    /\brecycling\b/i, /\bcircular economy\b/i, /\bhydrogen\b/i, /\bwaste\b/i),
  c('hardware', 'Hardware & deep tech',
    /\bhardware\b/i, /\brobotics?\b/i, /\brobots?\b/i, /\baerospace\b/i, /\baircraft\b/i, /\baviation\b/i, /\bdefence\b/i,
    /\bdefense\b/i, /\bspace\b/i, /\bsatellites?\b/i, /\bsemiconductors?\b/i, /\bchips?\b/i, /\bmanufacturing\b/i,
    /\bindustrial\b/i, /\biot\b/i, /\bsensors?\b/i, /\bautonomous\b/i, /\blidar\b/i, /\b3d printing\b/i, /\bcnc\b/i,
    /\bmachines?\b/i, /\bmachinery\b/i, /\bdeep ?tech\b/i),
  c('proptech', 'Proptech',
    /\breal estate\b/i, /\bproptech\b/i, /\bproperty\b/i, /\bproperties\b/i, /\bhousing\b/i, /\bhomes?\b/i, /\brentals?\b/i,
    /\bconstruction\b/i, /\bapartments?\b/i, /\bresale\b/i, /\bco-?working\b/i, /\bcoworking\b/i),
  c('saas', 'SaaS & B2B',
    /\bsaas\b/i, /\bb2b\b/i, /\benterprise software\b/i, /\bcrm\b/i, /\berp\b/i, /\bsales\b/i, /\bmarketing\b/i, /\bhr tech\b/i,
    /\bhuman resources\b/i, /\brecruiting\b/i, /\btalent\b/i, /\bproductivity\b/i, /\bworkflow\b/i, /\blegaltech\b/i, /\bgovtech\b/i,
    /\bcompliance\b/i, /\bcustomer support\b/i, /\blead generation\b/i, /\boutreach\b/i, /\bvertical saas\b/i, /\bback office\b/i),
  c('devtools', 'Developer tools',
    /\bdeveloper tools?\b/i, /\bdevtools\b/i, /\bdeveloper platform\b/i, /\bsdks?\b/i, /\bdeveloper experience\b/i, /\bdevops\b/i,
    /\bobservability\b/i, /\binfrastructure\b/i, /\bcloud computing\b/i, /\bplatform engineering\b/i),
  c('api', 'APIs', /\bapis?\b/i),
  c('open source', 'Open source', /\bopen[- ]source\b/i),
  c('design', 'Design', /\bproduct design\b/i, /\bui\/ux\b/i, /\bux\b/i, /\bdesign systems?\b/i, /\bdesigner\b/i),
];

/** Return canonical skill names matched in text (deduped, ordered by first appearance). */
export function extractSkills(text: string | null | undefined): string[] {
  if (!text) return [];
  const hits: { name: string; index: number }[] = [];
  for (const skill of SKILLS) {
    let first = Infinity;
    for (const pattern of skill.patterns) {
      const match = pattern.exec(text);
      if (match && match.index < first) first = match.index;
      pattern.lastIndex = 0;
    }
    if (first !== Infinity) hits.push({ name: skill.name, index: first });
  }
  hits.sort((a, b) => a.index - b.index || a.name.localeCompare(b.name));
  return dedupeBy(hits.map((h) => h.name), (v) => v.toLowerCase());
}

/** Return domain concepts matched in text (deduped by key, ordered by first appearance). */
export function extractDomainConcepts(text: string | null | undefined): { key: string; label: string }[] {
  if (!text) return [];
  const hits: { key: string; label: string; index: number }[] = [];
  for (const concept of DOMAIN_CONCEPTS) {
    let first = Infinity;
    for (const pattern of concept.patterns) {
      const match = pattern.exec(text);
      if (match && match.index < first) first = match.index;
      pattern.lastIndex = 0;
    }
    if (first !== Infinity) hits.push({ key: concept.key, label: concept.label, index: first });
  }
  hits.sort((a, b) => a.index - b.index || a.key.localeCompare(b.key));
  return dedupeBy(hits.map(({ key, label }) => ({ key, label })), (v) => v.key);
}

/** All skills + domain concepts with canonical labels, merged by key. */
export function extractConceptLabels(text: string | null | undefined): { key: string; label: string }[] {
  const skills = extractSkills(text).map((name) => ({ key: name.toLowerCase(), label: name }));
  const domains = extractDomainConcepts(text);
  return dedupeBy([...skills, ...domains], (v) => v.key);
}

const SKILL_NAME_SET = new Set(SKILLS.map((skill) => skill.name));
export function isSkillLabel(label: string): boolean {
  return SKILL_NAME_SET.has(label);
}

const INLINE_DOMAIN_LABELS: Record<string, string> = {
  'Fintech': 'fintech',
  'Healthcare & life sciences': 'healthcare & life sciences',
  'Edtech': 'edtech',
  'Consumer & commerce': 'consumer & commerce',
  'Logistics & supply chain': 'logistics & supply chain',
  'Climate & energy': 'climate & energy',
  'Hardware & deep tech': 'hardware & deep tech',
  'Proptech': 'proptech',
  'SaaS & B2B': 'SaaS & B2B',
  'Developer tools': 'developer tools',
  'APIs': 'APIs',
  'Open source': 'open source',
  'Design': 'design',
};

/** Casing that reads naturally mid-sentence, e.g. "AI agents, developer tools, and fintech". */
export function labelForSentence(label: string): string {
  if (SKILL_NAME_SET.has(label)) return label;
  return INLINE_DOMAIN_LABELS[label] ?? label.charAt(0).toLowerCase() + label.slice(1);
}

function dedupeBy<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
