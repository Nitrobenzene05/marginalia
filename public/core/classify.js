// Each discipline groups its keywords by weight, highest first.
const vocabulary = [
  ['cs-ai', '计算机科学 · 人工智能', 'Computer Science · AI', [
    [
      'machine learning', 'deep learning', 'large language model', 'large language models',
      'neural network', 'neural networks', 'transformer architecture', 'self attention',
      'reinforcement learning', 'computer vision', 'natural language processing', 'diffusion model',
    ],
    [
      'language model', 'language models', 'transformer', 'attention mechanism',
      'fine tuning', 'pretraining', 'tokenization', 'image segmentation',
      'object detection', 'few shot learning', 'representation learning',
    ],
    [
      'benchmark dataset', 'embedding', 'classification accuracy', 'training data',
      'inference latency', 'image generation', 'gradient descent', 'encoder decoder',
    ],
  ]],
  ['cs-systems', '计算机科学 · 系统与网络', 'Computer Science · Systems and Networking', [
    [
      'operating system', 'distributed system', 'distributed systems', 'network protocol',
      'packet switching', 'file system', 'software defined networking', 'congestion control',
      'computer architecture', 'cybersecurity',
    ],
    [
      'virtual machine', 'container orchestration', 'cloud computing', 'edge computing',
      'cache coherence', 'database engine', 'memory management', 'consensus protocol',
      'load balancing', 'compiler optimization', 'parallel computing',
    ],
    [
      'throughput', 'bandwidth', 'fault tolerance', 'scheduler',
      'packet loss', 'system call', 'concurrency', 'kernel module',
      'data center',
    ],
  ]],
  ['math', '基础科学 · 数学', 'Mathematics', [
    [
      'algebraic geometry', 'number theory', 'differential geometry', 'partial differential equation',
      'partial differential equations', 'homotopy theory', 'functional analysis', 'measure theory',
      'graph theory', 'group theory',
    ],
    [
      'banach space', 'hilbert space', 'riemann hypothesis', 'modular form',
      'symplectic geometry', 'martingale convergence', 'variational inequality', 'prime numbers',
      'lie algebra', 'spectral theorem', 'combinatorics',
    ],
    [
      'theorem', 'lemma', 'bijection', 'eigenvalue',
      'proof by induction', 'manifold', 'topology', 'asymptotic expansion',
    ],
  ]],
  ['statistics', '基础科学 · 统计学', 'Statistics', [
    [
      'statistical inference', 'bayesian inference', 'maximum likelihood', 'confidence interval',
      'hypothesis testing', 'sampling distribution', 'causal inference', 'mixed effects model',
      'statistical power', 'survival analysis',
    ],
    [
      'multivariate analysis', 'credible interval', 'posterior distribution', 'prior distribution',
      'bootstrap resampling', 'regression analysis', 'time series analysis', 'point estimator',
      'generalized linear model', 'multiple testing',
    ],
    [
      'p value', 'variance', 'sample size', 'cross validation',
      'correlation coefficient', 'hazard ratio', 'missing data', 'random effects',
      'covariate',
    ],
  ]],
  ['physics', '自然科学 · 物理学', 'Physics', [
    [
      'quantum mechanics', 'quantum field theory', 'particle physics', 'condensed matter',
      'general relativity', 'quantum entanglement', 'standard model', 'higgs boson',
      'quantum chromodynamics', 'statistical mechanics',
    ],
    [
      'wave function', 'hamiltonian', 'gauge theory', 'superconductivity',
      'scattering amplitude', 'phase transition', 'spin orbit coupling', 'quantum optics',
      'plasma physics', 'renormalization', 'nonlinear dynamics',
    ],
    [
      'photon', 'electron spin', 'magnetic field', 'energy spectrum',
      'critical temperature', 'thermodynamics', 'lattice model', 'gravitational wave',
    ],
  ]],
  ['astronomy', '自然科学 · 天文学', 'Astronomy', [
    [
      'exoplanet', 'stellar evolution', 'galaxy formation', 'cosmic microwave background',
      'dark matter halo', 'astrophysics', 'redshift survey', 'accretion disk',
      'stellar population', 'planetary nebula',
    ],
    [
      'supernova', 'pulsar', 'quasar', 'black hole',
      'neutron star', 'star formation', 'interstellar medium', 'dark energy',
      'galactic nucleus', 'orbital period',
    ],
    [
      'spectroscopic redshift', 'radio telescope', 'photometry', 'celestial',
      'orbital resonance', 'light curve', 'solar flare', 'mass luminosity',
    ],
  ]],
  ['chemistry', '自然科学 · 化学', 'Chemistry', [
    [
      'organic synthesis', 'reaction mechanism', 'organometallic', 'chemical kinetics',
      'synthetic chemistry', 'catalytic cycle', 'reaction pathway', 'stereoselectivity',
      'nucleophilic substitution', 'electrochemistry',
    ],
    [
      'oxidation state', 'reaction yield', 'mass spectrometry', 'chromatography',
      'infrared spectroscopy', 'nuclear magnetic resonance', 'molecular orbital', 'activation energy',
      'transition state', 'coordination complex',
    ],
    [
      'solvent', 'reagent', 'ligand', 'catalyst',
      'titration', 'chemical bond', 'hydrogen bond', 'electrolyte',
      'aqueous solution',
    ],
  ]],
  ['materials', '自然科学 · 材料科学', 'Materials Science', [
    [
      'materials science', 'crystal structure', 'grain boundary', 'thin film deposition',
      'alloy design', 'microstructure evolution', 'phase diagram', 'polymer composite',
      'mechanical properties', 'additive manufacturing',
    ],
    [
      'tensile strength', 'fracture toughness', 'young modulus', 'density functional theory',
      'scanning electron microscopy', 'x ray diffraction', 'nanoparticle', 'nanocomposite',
      'solid electrolyte', 'crystal lattice',
    ],
    [
      'porosity', 'annealing', 'sintering', 'hardness',
      'dislocation density', 'surface morphology', 'conductivity', 'fatigue resistance',
    ],
  ]],
  ['biology', '生命科学 · 生物学', 'Biology', [
    [
      'protein folding', 'gene expression', 'genome sequencing', 'transcriptomics',
      'cell signaling', 'molecular biology', 'protein structure', 'gene regulation',
      'dna replication', 'functional genomics', 'cell biology',
    ],
    [
      'amino acid sequence', 'protein interaction', 'single cell sequencing', 'transcription factor',
      'gene knockout', 'evolutionary biology', 'conserved residues', 'enzymatic activity',
      'messenger rna', 'metabolic pathway', 'gene editing',
    ],
    [
      'phenotype', 'genotype', 'protein complex', 'cell culture',
      'cell membrane', 'molecular dynamics', 'phylogeny', 'organism',
      'mutation',
    ],
  ]],
  ['medicine', '健康科学 · 医学', 'Medicine', [
    [
      'clinical trial', 'clinical trials', 'randomized controlled trial', 'clinical outcomes',
      'patient cohort', 'disease progression', 'diagnostic criteria', 'treatment efficacy',
      'clinical practice', 'adverse events',
    ],
    [
      'patient survival', 'case control study', 'therapeutic intervention', 'biomarker',
      'immunotherapy', 'comorbidity', 'clinical diagnosis', 'precision medicine',
      'drug dosage', 'medical imaging',
    ],
    [
      'morbidity', 'mortality', 'hospital admission', 'follow up',
      'placebo', 'treatment group', 'disease prevalence', 'treatment response',
      'symptom severity',
    ],
  ]],
  ['neuroscience', '生命科学 · 神经科学', 'Neuroscience', [
    [
      'synaptic plasticity', 'neural circuits', 'neural circuitry', 'neurotransmitter',
      'action potential', 'neuroimaging', 'electroencephalography', 'brain connectivity',
      'long term potentiation', 'functional mri',
    ],
    [
      'hippocampus', 'prefrontal cortex', 'cortical activity', 'neural oscillations',
      'ion channel', 'spike train', 'dopamine signaling', 'synaptic transmission',
      'brain stimulation', 'neurodegeneration',
    ],
    [
      'neuron', 'dendrite', 'axon', 'gray matter',
      'brain region', 'sensorimotor', 'neural activity', 'glial cells',
      'neurobiology',
    ],
  ]],
  ['psychology', '行为科学 · 心理学', 'Psychology', [
    [
      'cognitive psychology', 'working memory', 'cognitive behavioral therapy', 'personality traits',
      'psychological distress', 'mental health', 'attachment theory', 'behavioral experiment',
      'social cognition', 'emotion regulation',
    ],
    [
      'reaction time', 'implicit bias', 'cognitive load', 'executive function',
      'perceived stress', 'self efficacy', 'psychometric assessment', 'visual attention',
      'developmental psychology', 'cognitive performance',
    ],
    [
      'motivation', 'anxiety', 'depression', 'questionnaire',
      'self report', 'perception', 'recall accuracy', 'attentional control',
      'learning behavior',
    ],
  ]],
  ['economics', '经济科学 · 经济学', 'Economics', [
    [
      'dsge', 'dynamic stochastic general equilibrium', 'monetary policy', 'fiscal policy',
      'economic growth', 'macroeconomic model', 'general equilibrium', 'labor economics',
      'business cycle', 'economic welfare',
    ],
    [
      'central bank', 'inflation expectations', 'interest rate rule', 'output gap',
      'productivity growth', 'labor market', 'economic development', 'consumer demand',
      'market equilibrium', 'supply shock', 'monetary transmission',
    ],
    [
      'inflation', 'unemployment', 'gross domestic product', 'price level',
      'economic shocks', 'economic policy', 'wage growth', 'income elasticity',
    ],
  ]],
  ['finance', '经济科学 · 金融', 'Finance', [
    [
      'asset pricing', 'portfolio optimization', 'derivatives pricing', 'option pricing',
      'financial markets', 'credit risk', 'market microstructure', 'risk management',
      'capital asset pricing model', 'quantitative finance',
    ],
    [
      'volatility modeling', 'stock returns', 'bond yields', 'yield curve',
      'liquidity risk', 'hedge fund', 'asset allocation', 'value at risk',
      'financial derivatives', 'interest rate swap',
    ],
    [
      'arbitrage', 'leverage', 'market liquidity', 'futures contracts',
      'risk premium', 'equity market', 'credit default', 'investment portfolio',
      'market volatility',
    ],
  ]],
  ['electrical', '工程技术 · 电子与电气工程', 'Electrical and Electronic Engineering', [
    [
      'power electronics', 'signal processing', 'integrated circuit', 'control systems',
      'wireless communications', 'digital signal processing', 'power converter', 'antenna array',
      'semiconductor device', 'electric power systems',
    ],
    [
      'power grid', 'circuit design', 'modulation scheme', 'frequency response',
      'switching frequency', 'power amplifier', 'channel estimation', 'filter design',
      'feedback control', 'model predictive control',
    ],
    [
      'voltage', 'current density', 'impedance', 'signal to noise ratio',
      'transistor', 'harmonic distortion', 'bit error rate', 'circuit topology',
      'fault detection',
    ],
  ]],
  ['mechanical', '工程技术 · 机械与航空航天', 'Mechanical and Aerospace Engineering', [
    [
      'computational fluid dynamics', 'aerodynamics', 'airfoil', 'turbomachinery',
      'spacecraft dynamics', 'flight control', 'propulsion system', 'multibody dynamics',
      'compressible flow', 'mechanical design',
    ],
    [
      'boundary layer', 'reynolds number', 'navier stokes', 'supersonic flow',
      'wind tunnel', 'heat transfer', 'multiphase flow', 'rotor dynamics',
      'robotic manipulator', 'structural vibration',
    ],
    [
      'drag coefficient', 'lift coefficient', 'mach number', 'turbulence',
      'vibration response', 'heat exchanger', 'thrust', 'fluid flow',
      'actuator',
    ],
  ]],
  ['civil-environment', '工程技术 · 土木与环境工程', 'Civil and Environmental Engineering', [
    [
      'civil engineering', 'environmental engineering', 'reinforced concrete', 'structural engineering',
      'geotechnical engineering', 'wastewater treatment', 'seismic design', 'water treatment',
      'activated sludge', 'water quality',
    ],
    [
      'soil mechanics', 'structural integrity', 'bearing capacity', 'bridge deck',
      'building materials', 'urban drainage', 'air pollution', 'solid waste',
      'membrane filtration', 'groundwater contamination',
    ],
    [
      'concrete strength', 'shear stress', 'settlement', 'pollutant removal',
      'stormwater', 'infrastructure', 'life cycle assessment', 'emission factors',
      'traffic flow',
    ],
  ]],
  ['earth-science', '自然科学 · 地球科学', 'Earth Science', [
    [
      'plate tectonics', 'climate model', 'seismic tomography', 'geochemistry',
      'physical oceanography', 'paleoclimate', 'atmospheric circulation', 'geophysical inversion',
      'sediment transport', 'hydrological model',
    ],
    [
      'earthquake magnitude', 'remote sensing', 'tectonic plate', 'sea surface temperature',
      'ocean circulation', 'climate variability', 'sedimentary basin', 'mantle convection',
      'mineral composition', 'precipitation extremes',
    ],
    [
      'monsoon', 'soil moisture', 'glacier', 'geology',
      'stratigraphy', 'surface runoff', 'sea level rise', 'carbon cycle',
      'watershed',
    ],
  ]],
  ['social-political', '社会科学 · 社会学与政治学', 'Sociology and Political Science', [
    [
      'political science', 'political participation', 'voter turnout', 'public opinion',
      'social stratification', 'social mobility', 'electoral system', 'international relations',
      'social movements', 'political polarization',
    ],
    [
      'ethnographic study', 'socioeconomic status', 'social inequality', 'policy implementation',
      'civic engagement', 'party identification', 'political institutions', 'social capital',
      'collective action', 'comparative politics',
    ],
    [
      'governance', 'voting behavior', 'power relations', 'migration patterns',
      'political representation', 'social norms', 'qualitative interviews', 'democratic institutions',
      'political economy',
    ],
  ]],
  ['linguistics', '人文科学 · 语言学', 'Linguistics', [
    [
      'linguistic typology', 'phonological analysis', 'acoustic phonetics', 'syntactic structure',
      'morphosyntax', 'second language acquisition', 'grammaticalization', 'generative grammar',
      'sociolinguistics', 'lexical semantics',
    ],
    [
      'phoneme', 'inflectional morphology', 'semantic interpretation', 'pragmatics',
      'phonological system', 'bilingual speaker', 'intonation contour', 'vowel formants',
      'language change', 'syntactic parsing',
    ],
    [
      'utterance', 'lexicon', 'morpheme', 'discourse analysis',
      'word order', 'language variation', 'grammatical structure', 'corpus linguistics',
      'consonant cluster',
    ],
  ]],
  ['education', '社会科学 · 教育学', 'Education', [
    [
      'educational research', 'educational attainment', 'classroom instruction', 'teacher education',
      'formative assessment', 'curriculum design', 'pedagogical approach', 'educational intervention',
      'instructional design', 'higher education',
    ],
    [
      'student achievement', 'learning outcomes', 'academic performance', 'classroom observation',
      'student engagement', 'blended learning', 'teaching practices', 'teacher training',
      'learning environment', 'school climate',
    ],
    [
      'curriculum', 'pedagogy', 'literacy skills', 'lesson plan',
      'student learning', 'learning analytics', 'assessment rubric', 'student retention',
      'inquiry based learning',
    ],
  ]],
]

export const DISCIPLINES = vocabulary.map(([id, zh, en]) => ({ id, zh, en }))

const disciplineById = new Map(DISCIPLINES.map(discipline => [discipline.id, discipline]))
const longestPhrase = Math.max(...vocabulary.flatMap(([, , , groups]) =>
  groups.flatMap(terms => terms.map(term => term.split(' ').length))))
const wordPattern = /[\p{L}\p{M}\p{N}_]+/gu
const phraseSeparator = /^[\s\p{Pd}]+$/u

function collectPhrases(input, phrases = new Set(), wordLimit = Infinity) {
  const precedingWords = []
  let previousEnd = 0
  let wordCount = 0

  for (const match of input.matchAll(wordPattern)) {
    if (wordCount === wordLimit) break
    wordCount += 1
    if (!phraseSeparator.test(input.slice(previousEnd, match.index))) precedingWords.length = 0

    const word = match[0].toLowerCase()
    let phrase = word
    phrases.add(phrase)
    for (let index = precedingWords.length - 1; index >= 0; index -= 1) {
      phrase = `${precedingWords[index]} ${phrase}`
      phrases.add(phrase)
    }
    precedingWords.push(word)
    if (precedingWords.length === longestPhrase) precedingWords.shift()
    previousEnd = match.index + match[0].length
  }

  return phrases
}

function asPercentages(ranked) {
  if (ranked.length === 0) return []
  const total = ranked.reduce((sum, [, weight]) => sum + weight, 0)
  const shares = ranked.map(([id, weight]) => ({
    ...disciplineById.get(id),
    score: Math.floor(weight * 100 / total),
  }))

  // Give leftover points to the largest fractional remainders, in ranking order on ties.
  const remainders = ranked.map(([, weight], index) => ({
    index, remainder: (weight * 100) % total,
  })).sort((a, b) => b.remainder - a.remainder)
  const pointsLeft = 100 - shares.reduce((sum, { score }) => sum + score, 0)
  for (const { index } of remainders.slice(0, pointsLeft)) shares[index].score += 1
  return shares
}

export function classify({ title = '', abstract = '', keywords = [], text = '' } = {}) {
  const keywordPhrases = new Set()
  for (const keyword of keywords) collectPhrases(keyword, keywordPhrases)

  const fields = [
    [collectPhrases(title), 3],
    [keywordPhrases, 3],
    [collectPhrases(abstract), 2],
    [collectPhrases(text, new Set(), 6000), 1],
  ]
  const ranked = vocabulary.map(([id, , , groups]) => {
    let score = 0
    for (const [index, terms] of groups.entries()) {
      for (const term of terms) {
        for (const [phrases, multiplier] of fields) {
          if (phrases.has(term)) score += (3 - index) * multiplier
        }
      }
    }
    return [id, score]
  }).filter(([, score]) => score > 0).sort((a, b) => b[1] - a[1]).slice(0, 3)

  return asPercentages(ranked)
}

const arxivDisciplines = new Map([
  ['cs-ai', 'cs.ai cs.cl cs.cv cs.lg cs.ma cs.ne cs.ro cs.sd stat.ml'],
  ['cs-systems', 'cs'],
  ['math', 'math'],
  ['statistics', 'stat math.st'],
  ['physics', 'physics cond-mat quant-ph hep-ex hep-lat hep-ph hep-th gr-qc nlin nucl-ex nucl-th math-ph math.mp acc-phys atom-ph chao-dyn plasm-ph supr-con'],
  ['astronomy', 'astro-ph physics.space-ph'],
  ['chemistry', 'physics.chem-ph chem-ph'],
  ['materials', 'cond-mat.mtrl-sci mtrl-th'],
  ['biology', 'q-bio physics.bio-ph'],
  ['neuroscience', 'q-bio.nc'],
  ['economics', 'econ q-fin.ec'],
  ['finance', 'q-fin'],
  ['electrical', 'eess cs.sy'],
  ['mechanical', 'physics.flu-dyn'],
  ['earth-science', 'physics.ao-ph physics.geo-ph ao-sci'],
  ['social-political', 'cs.cy'],
  ['linguistics', 'cmp-lg'],
].flatMap(([id, codes]) => codes.split(' ').map(code => [code, id])))

export function fromArxiv(categories) {
  const disciplines = []
  for (const category of new Set(categories.map(code => code.trim().toLowerCase()))) {
    const family = category.split('.')[0]
    const id = arxivDisciplines.get(category) ?? arxivDisciplines.get(family)
    if (id) disciplines.push(id)
  }

  if (disciplines.length === 0) return []
  if (disciplines.length === 1) return asPercentages([[disciplines[0], 1]])

  // Use integer weights so splitting the secondary share introduces no rounding drift.
  const votes = new Map([[disciplines[0], 60 * (disciplines.length - 1)]])
  for (const id of disciplines.slice(1)) votes.set(id, (votes.get(id) ?? 0) + 40)
  return asPercentages([...votes].sort((a, b) => b[1] - a[1]))
}
