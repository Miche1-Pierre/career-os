// i18n-ignore-file: French and English text of the sample data, side by side.
/**
 * Text of the demonstration data (« Découvrir avec des exemples »), one block per language with exactly the same shape
 * (checked by the type: `en` must match `fr`). `demo.ts` holds the structure (statuses, dates, amounts, links) and
 * takes its words from here, so the sample data is written in the language of the interface when it is loaded.
 * Company and people names are the same in every language; technology names stay as they are.
 */
import type { Locale } from "@/i18n/locales";

const fr = {
  documentDescription: "Document de démonstration",
  pdfVersion: (n: number) => `Version ${n} : fichier de démonstration créé par Career OS`,
  tags: {
    healthTech: "HealthTech",
    startup: "Startup",
    france: "France",
    software: "Logiciel",
    international: "International",
    largeCompany: "Grand groupe",
    ai: "IA",
    product: "Produit",
    bioinformatics: "Bio-informatique",
    master: "Master",
    fullStack: "Full-stack",
    remote: "Télétravail",
    asia: "Asie",
  },
  docs: {
    cvHealth: {
      name: "CV HealthTech",
      versions: [
        { fileName: "CV-HealthTech-v1.pdf", lines: ["Ingénieur logiciel, orientation HealthTech", "TypeScript, React, Node.js"] },
        { fileName: "CV-HealthTech-v2.pdf", lines: ["Ingénieur logiciel, orientation HealthTech", "TypeScript, React, Node.js, PostgreSQL", "+ Projet de santé numérique"], label: "Ajout du projet de santé numérique" },
        { fileName: "CV-HealthTech-v3.pdf", lines: ["Ingénieur logiciel, orientation HealthTech", "TypeScript, React, Node.js, PostgreSQL, AWS", "+ Fonctionnalités IA"], label: "AWS et fonctionnalités IA" },
      ],
    },
    cvGeneral: { name: "CV généraliste", fileName: "CV-Generaliste.pdf", lines: ["CV généraliste"] },
    cvAi: { name: "CV Produit IA", fileName: "CV-Produit-IA.pdf", lines: ["Ingénieur produit IA"] },
    letterZefir: { name: "Lettre de motivation Zefir", fileName: "Lettre-Zefir.pdf", lines: ["Lettre de motivation pour Zefir"] },
    letterGeneric: { name: "Lettre HealthTech générique", fileName: "Lettre-HealthTech.pdf", lines: ["Lettre de motivation HealthTech réutilisable"] },
    transcript: { name: "Relevé de notes Master 1", fileName: "Releve-M1.pdf", lines: ["Relevé de notes, Master 1"] },
  },
  opps: {
    zefir: {
      summary: "Poste d'ingénieur logiciel senior dans une startup en forte croissance : conception de la plateforme produit (TypeScript/React/Node.js) et encadrement technique.",
      responsibilities: ["Concevoir et développer de nouvelles fonctionnalités de bout en bout", "Améliorer la fiabilité et les performances de la plateforme", "Accompagner les ingénieurs juniors et relire le code"],
      requirements: ["5 ans d'expérience ou plus en développement logiciel", "Solide expérience de TypeScript et React", "Expérience des systèmes distribués", "Anglais courant"],
      niceToHave: ["Kubernetes", "Python", "Expérience en scale-up"],
      benefits: ["Télétravail hybride (3 jours par semaine au bureau)", "Stock-options", "Titres-restaurant Swile"],
      salaryText: "70–87 k€ brut annuel",
      recruiterRole: "Recruteur",
      managerRole: "Manager du poste",
      evidence: { salary: "Salaire : 70–87 k€ brut annuel", city: "Basé à Paris (hybride, 3 jours au bureau)", remote: "hybride, 3 jours au bureau", country: "Basé à Paris", seniority: "5 ans d'expérience ou plus" },
    },
    roche: {
      title: "Software Engineer, Digital Health",
      summary: "Développement d'applications de santé numérique pour les patients et les soignants au sein de l'équipe Digital Health.",
      requirements: ["Master en informatique ou dans un domaine proche", "3 ans d'expérience ou plus en développement d'applications web", "Une expérience en environnement réglementé est un plus", "Anglais exigé, allemand apprécié"],
      recruiterRole: "Recruteur",
    },
    siemens: {
      title: "AI Product Manager, Imaging",
      summary: "Product manager pour des fonctionnalités d'IA appliquées à l'imagerie médicale, en lien avec les équipes R&D et cliniques.",
      requirements: ["Expérience de product manager ou de product owner", "Compréhension des produits de machine learning", "Anglais courant", "Connaissance du domaine médical appréciée"],
      skills: ["Product management", "Machine learning", "Gestion des parties prenantes", "Roadmap"],
    },
    master: {
      title: "Master Bio-informatique",
      summary: "Master en bio-informatique (génomique, algorithmique, apprentissage automatique pour la biologie), accessible sur dossier.",
      requirements: ["Licence en informatique, biologie ou mathématiques", "Bases de programmation (Python)", "Anglais niveau B2"],
      skills: ["Python", "Statistiques", "Bases de biologie moléculaire"],
      requiredDocuments: ["CV", "Lettre de motivation", "Relevés de notes (L3, M1)", "2 lettres de recommandation", "Certificat de langue anglaise (B2)"],
      details: {
        department: "UFR Sciences du Vivant",
        level: "Master (M1–M2)",
        entryYear: "Septembre 2027",
        duration: "2 ans",
        teachingLanguage: "Français et anglais",
        languageRequirement: "Anglais B2 (TOEIC 785 ou équivalent)",
        tuitionFees: "≈ 250 €/an",
        subjects: ["Génomique", "Algorithmique", "Machine learning pour la biologie", "Bio-informatique structurale"],
        careerOutcomes: ["Bio-informaticien·ne", "Data scientist en biotech", "Doctorat"],
      },
      contactRole: "Responsable du master",
      contactOpportunityRole: "Responsable de la formation",
    },
    epfl: {
      summary: "Master of Science de 2 ans avec une orientation bio-informatique et biologie computationnelle.",
      requirements: ["Bachelor en sciences de la vie, informatique ou ingénierie", "Anglais C1"],
      details: { entryYear: "Septembre 2027", duration: "2 ans", teachingLanguage: "Anglais", languageRequirement: "Anglais C1", tuitionFees: "730 CHF par semestre" },
    },
    doctolib: { sourceDetail: "Recommandé par Thomas (ancien collègue)" },
    owkin: { salaryText: "65–75 k€" },
    datadog: { title: "Software Engineer, Product Analytics" },
    sanofi: { title: "VIE Data Engineer, Digital", sourceDetail: "Business France (Mon Volontariat International)", duration: "24 mois", languages: ["Anglais"] },
  },
  interviews: {
    recruiterRole: "Recruteur",
    managerRole: "Engineering Manager",
    hrFeedback: "Échange positif : motivations, parcours, prétentions (dans la fourchette). Prochaine étape : entretien technique.",
    techPreparation: "## Projets à présenter\n- Plateforme de télésuivi (Node.js + PostgreSQL)\n- Fonctionnalité IA de tri de documents\n\n## Points à revoir\n- Systèmes distribués : files de messages, idempotence\n- Conception d'API",
    questions: [
      { question: "Parlez-moi d'un incident de production que vous avez résolu.", answer: "Méthode STAR : panne de la file de jobs, diagnostic, correctif idempotent, post-mortem." },
      { question: "Comment concevriez-vous un système de notifications à grande échelle ?", answer: null },
      { question: "Comment l'équipe gère-t-elle la dette technique ?", answer: null },
      { question: "Comment se passe l'intégration d'un·e ingénieur·e senior ?", answer: null },
    ],
  },
  timeline: {
    imported: "Importée (extraction IA)",
    capturedFrom: "Capturée depuis LinkedIn.",
    created: "Opportunité créée",
    applied: "Candidature envoyée",
    hrInvitation: {
      title: "Invitation à un entretien RH",
      body: "Bonjour,\n\nMerci pour votre candidature au poste de Senior Software Engineer. Seriez-vous disponible pour un premier échange de 30 minutes ?\n\nJean Dupont, Talent Acquisition",
    },
    hrDone: { title: "Entretien RH terminé : réussi", body: "Échange positif, prochaine étape : entretien technique." },
    techScheduled: (when: string) => `Entretien technique planifié : ${when}`,
    rocheAck: { title: "Candidature reçue (réponse automatique)", body: "Thank you for applying to Roche." },
    masterNote: { title: "Échange avec Dr. Laurent", body: "Les profils informatique et biologie sont appréciés. Mettre en avant les projets data santé." },
    doctolibReply: { title: "Réponse négative", body: "Nous avons choisi de poursuivre avec d'autres profils." },
    rejected: "Refus",
    followUp: (n: number) => `Relance n°${n} envoyée`,
    offer: { title: "Offre reçue", body: "Offre : 72 k€ + BSPCE. Réponse attendue sous 10 jours." },
  },
  analysis: {
    summary: "Bonne correspondance technique sur le cœur de la stack ; deux exigences restent à clarifier (systèmes distribués, Kubernetes).",
    technical: { label: "Adéquation technique", rationale: "TypeScript, React, Node.js et PostgreSQL figurent dans l'annonce et dans le profil.", gaps: ["Kubernetes (apprécié)"] },
    experience: { label: "Expérience", rationale: "L'annonce demande 5 ans ou plus ; le profil en mentionne 4 à 5 selon le calcul.", gaps: ["5 ans d'expérience ou plus (à confirmer)"] },
    domain: { label: "Secteur", rationale: "Le secteur exact n'est pas précisé dans l'annonce." },
    potentialGaps: ["Expérience des systèmes distribués", "Kubernetes"],
    questionsToClarify: ["Quelle part de télétravail après la période d'essai ?", "Quelle est la taille de l'équipe produit ?"],
    talkingPoints: ["Projet de plateforme de télésuivi (Node.js/PostgreSQL)", "Fonctionnalité IA en production"],
    caveats: ["Analyse basée uniquement sur l'annonce et le profil saisi."],
  },
  goals: {
    applications: "20 candidatures ce mois-ci",
    healthTech: "5 candidatures HealthTech",
    programs: "10 masters en bio-informatique explorés",
  },
  posting: {
    title: "Withings : Software Engineer, Health Data Platform",
    text: `Withings : Software Engineer, Health Data Platform (H/F)
Issy-les-Moulineaux, France · CDI · Hybride (2 jours de télétravail par semaine)

À propos
Withings conçoit des objets connectés de santé (balances, montres, tensiomètres) utilisés par des millions de personnes.

Vos missions
- Concevoir et développer les services de la plateforme de données de santé
- Garantir la qualité et la sécurité des données (RGPD, HDS)
- Collaborer avec les équipes produit et data science

Profil recherché
- 3 ans d'expérience minimum en développement backend
- Maîtrise de Python ou Go, et de PostgreSQL
- Expérience des architectures orientées événements (Kafka)
- Anglais professionnel

Les plus
- Connaissance des normes de santé (HL7, FHIR)
- Expérience avec Kubernetes

Rémunération : 55 000 – 68 000 € brut annuel selon expérience.
Candidatures jusqu'au 31 octobre.`,
    language: "fr",
    summary: "Poste d'ingénieur backend (CDI, hybride) sur la plateforme de données de santé de Withings à Issy-les-Moulineaux.",
    opportunitySummary: "Poste d'ingénieur backend (CDI, hybride) sur la plateforme de données de santé de Withings.",
    industry: "Objets connectés de santé",
    salaryText: "55 000 – 68 000 € brut annuel selon expérience",
    responsibilities: ["Concevoir et développer les services de la plateforme de données de santé", "Garantir la qualité et la sécurité des données (RGPD, HDS)", "Collaborer avec les équipes produit et data science"],
    requirements: ["3 ans d'expérience minimum en développement backend", "Maîtrise de Python ou Go, et de PostgreSQL", "Expérience des architectures orientées événements (Kafka)", "Anglais professionnel"],
    niceToHave: ["Connaissance des normes de santé (HL7, FHIR)", "Expérience avec Kubernetes"],
    skills: ["Développement backend", "Architecture orientée événements"],
    benefits: ["2 jours de télétravail par semaine"],
    questionsToClarify: ["La date limite du 31 octobre concerne-t-elle cette année ?", "Quelle est la taille de l'équipe plateforme ?"],
    evidence: {
      organization: "Withings : Software Engineer, Health Data Platform",
      place: "Issy-les-Moulineaux, France",
      remote: "Hybride (2 jours de télétravail par semaine)",
      contract: "CDI",
      experience: "3 ans d'expérience minimum en développement backend",
      salary: "55 000 – 68 000 € brut annuel selon expérience",
      industry: "objets connectés de santé",
      technologies: "Maîtrise de Python ou Go, et de PostgreSQL",
      requirements: "Profil recherché",
    },
    warning: "« Candidatures jusqu'au 31 octobre » : l'année n'est pas précisée. Date limite laissée vide, à confirmer.",
  },
  move: {
    title: "Installation à Paris",
    workAddress: "Boulevard Montmartre, 75009 Paris",
    incomeNote: "Salaire net de l'offre Owkin",
    lines: { phone: "Téléphone et internet", sport: "Escalade", leisure: "Sorties et extras", insurance: "Assurance habitation" },
    oneOff: { deposit: "Dépôt de garantie", moving: "Camion de déménagement", furniture: "Petits meubles" },
    places: { gym: "Salle d'escalade", station: "Gare de Lyon" },
    listings: {
      canal: "Studio meublé, Canal Saint-Martin",
      gareEst: "Studio près de la gare de l'Est",
      belleville: "Chambre en coliving, Belleville",
      montreuil: "Colocation avec jardin, Montreuil",
      republique: "Deux-pièces lumineux, République",
      oberkampf: "Studio rue Oberkampf",
    },
    agency: "Agence du Canal",
    canalNotes: "Visite avec l'agence. Demander si le dépôt de garantie peut se payer en deux fois.",
    chargesInclude: ["Électricité", "Internet", "Ménage des espaces communs"],
    booking: {
      cancellation: "Annulation gratuite jusqu'à 14 jours avant l'arrivée. Ensuite, le premier paiement n'est pas remboursé.",
      request: { title: "Envoyer la demande de réservation", detail: "Choisis tes dates et présente-toi en quelques lignes. Rien n'est payé tant que l'équipe n'a pas accepté.", quote: "Envoyez votre demande, l'équipe vous répond sous 48 h." },
      firstPayment: { title: "Premier paiement à l'acceptation", detail: "La moitié du premier mois, prélevée par la plateforme dès que l'équipe accepte.", when: "dès l'acceptation" },
      call: { title: "Appel de bienvenue", detail: "L'équipe t'appelle pour faire connaissance et t'expliquer l'arrivée : clés, règles de la maison, colocataires.", when: "dans la semaine qui suit l'acceptation" },
      secondPayment: { title: "Deuxième paiement", detail: "Le reste du premier mois, sur la plateforme." },
      deposit: { title: "Dépôt de garantie", detail: "Viré directement au propriétaire, rendu à la fin du séjour moins les éventuels dégâts.", when: "avant l'entrée" },
      moveIn: { title: "Emménagement", detail: "Remise des clés et état des lieux d'entrée avec l'équipe." },
      rent: { title: "Loyer mensuel", detail: "Tout compris : électricité, internet, ménage des espaces communs.", when: "le 1er de chaque mois" },
      moveOut: { title: "Départ et état des lieux de sortie", detail: "Le dépôt de garantie est rendu après l'état des lieux de sortie.", when: "à la fin du séjour (3 mois minimum)" },
    },
    procedures: {
      insurance: { title: "Assurance habitation", summary: "Une attestation est souvent demandée à la remise des clés.", steps: ["Comparer deux ou trois offres", "Souscrire le contrat", "Envoyer l'attestation pour le logement choisi"] },
      address: {
        title: "Changement d'adresse",
        summary: "Une fois sur place, donner la nouvelle adresse aux organismes, à la banque et à l'employeur.",
        steps: ["Déclarer la nouvelle adresse aux organismes (impôts, CAF, Assurance Maladie)", "Prévenir la banque et l'employeur", "Faire suivre le courrier quelques mois si besoin"],
      },
    },
    trips: {
      outbound: {
        title: "Aller : Lyon → Paris",
        notes: "Deux valises et un sac à dos, le reste part avec le camion. Prix d'exemple : vérifie-les sur SNCF Connect avant de réserver.",
        tgv: { title: "TGV INOUI direct", summary: "Le plus rapide, au prix plafonné de la Carte Avantage Jeune.", pros: ["Le plus rapide", "Un train presque toutes les heures"], cons: ["Plus cher sans la carte"], priceNote: "avec la Carte Avantage Jeune", frequency: "presque toutes les heures", bookingNote: "Voiture 14, place 52" },
        ouigo: { title: "OUIGO direct", summary: "Le TGV à bas prix de la SNCF, depuis la même gare.", pros: ["Souvent moins cher que le TGV INOUI"], cons: ["Un bagage et un petit sac compris, les autres sont payants"], priceNote: "selon le jour et l'heure", frequency: "6 à 8 par jour" },
        classic: { title: "OUIGO Train Classique via Dijon", summary: "Un train classique qui passe par Dijon, sans changement : 2 h 30 de plus, mais le moins cher.", pros: ["Le moins cher", "Sans changement"], cons: ["2 h 30 de plus", "2 à 3 trains par jour"], priceNote: "selon le jour et l'heure", frequency: "2 à 3 par jour" },
        bus: { title: "Bus direct", summary: "En car longue distance, de gare routière à gare routière.", pros: ["Une valise en soute comprise"], cons: ["Plus de 6 h de route"], priceNote: "selon le jour et l'heure", frequency: "une dizaine par jour" },
        carpool: { title: "Covoiturage", summary: "Avec un conducteur qui fait le trajet ce jour-là.", pros: ["Souvent moins cher que le train"], cons: ["Peu de place pour les bagages"], excluded: "Trop de bagages pour un covoiturage", frequency: "selon les conducteurs" },
      },
      weekends: {
        title: "Week-ends à Lyon",
        frequency: "un week-end sur deux",
        tgv: { title: "TGV INOUI", summary: "Paris Gare de Lyon → Lyon Part-Dieu, le vendredi soir.", pros: ["Le plus rapide"], cons: [], priceNote: "avec la Carte Avantage Jeune", frequency: "presque toutes les heures" },
        ouigo: { title: "OUIGO", summary: "Moins cher quand il est réservé tôt.", pros: ["Moins cher réservé tôt"], cons: ["Bagages limités"], priceNote: "selon le jour et l'heure", frequency: "6 à 8 par jour" },
      },
      cards: {
        avantage: { name: "Carte Avantage Jeune", validity: "1 an", benefit: "Prix plafonnés sur les TGV INOUI et les Intercités, et -30 % sur les autres prix", eligibility: "12 à 27 ans" },
        maxJeune: { name: "MAX JEUNE", validity: "abonnement mensuel", benefit: "Trajets en TGV INOUI et Intercités à 0 €, réservés à l'avance, dans la limite des places", eligibility: "16 à 27 ans", note: "79 € par mois, à comparer avec quatre trajets par mois au prix de la Carte Avantage." },
      },
    },
  },
};

export type DemoContent = typeof fr;

const en: DemoContent = {
  documentDescription: "Demo document",
  pdfVersion: (n: number) => `Version ${n}: demo file created by Career OS`,
  tags: {
    healthTech: "HealthTech",
    startup: "Startup",
    france: "France",
    software: "Software",
    international: "International",
    largeCompany: "Large company",
    ai: "AI",
    product: "Product",
    bioinformatics: "Bioinformatics",
    master: "Master's",
    fullStack: "Full-stack",
    remote: "Remote",
    asia: "Asia",
  },
  docs: {
    cvHealth: {
      name: "HealthTech CV",
      versions: [
        { fileName: "CV-HealthTech-v1.pdf", lines: ["Software engineer, HealthTech focus", "TypeScript, React, Node.js"] },
        { fileName: "CV-HealthTech-v2.pdf", lines: ["Software engineer, HealthTech focus", "TypeScript, React, Node.js, PostgreSQL", "+ Digital health project"], label: "Added the digital health project" },
        { fileName: "CV-HealthTech-v3.pdf", lines: ["Software engineer, HealthTech focus", "TypeScript, React, Node.js, PostgreSQL, AWS", "+ AI features"], label: "AWS and AI features" },
      ],
    },
    cvGeneral: { name: "General CV", fileName: "CV-General.pdf", lines: ["General CV"] },
    cvAi: { name: "AI Product CV", fileName: "CV-AI-Product.pdf", lines: ["AI product engineer"] },
    letterZefir: { name: "Zefir cover letter", fileName: "Cover-letter-Zefir.pdf", lines: ["Cover letter for Zefir"] },
    letterGeneric: { name: "Generic HealthTech cover letter", fileName: "Cover-letter-HealthTech.pdf", lines: ["Reusable HealthTech cover letter"] },
    transcript: { name: "First-year master's transcript", fileName: "Transcript-M1.pdf", lines: ["Academic transcript, first year of the master's"] },
  },
  opps: {
    zefir: {
      summary: "Senior software engineer role at a fast-growing startup: designing the product platform (TypeScript/React/Node.js) and providing technical leadership.",
      responsibilities: ["Design and build new product features end to end", "Improve the reliability and performance of the platform", "Mentor junior engineers and review code"],
      requirements: ["5+ years of experience in software engineering", "Strong experience with TypeScript and React", "Experience with distributed systems", "Fluent English"],
      niceToHave: ["Kubernetes", "Python", "Experience in a scale-up"],
      benefits: ["Hybrid work (3 days a week in the office)", "Stock options", "Swile meal vouchers"],
      salaryText: "€70–87k gross per year",
      recruiterRole: "Recruiter",
      managerRole: "Hiring manager",
      evidence: { salary: "Salary: €70–87k gross per year", city: "Based in Paris (hybrid, 3 days in the office)", remote: "hybrid, 3 days in the office", country: "Based in Paris", seniority: "5+ years of experience" },
    },
    roche: {
      title: "Software Engineer, Digital Health",
      summary: "Building digital health applications for patients and caregivers in the Digital Health team.",
      requirements: ["Master's degree in Computer Science or a related field", "3+ years building web applications", "Experience in regulated environments is a plus", "English required, German is a plus"],
      recruiterRole: "Recruiter",
    },
    siemens: {
      title: "AI Product Manager, Imaging",
      summary: "Product manager for AI features in medical imaging, working with the R&D and clinical teams.",
      requirements: ["Experience as a product manager or product owner", "Understanding of machine learning products", "Fluent English", "Medical domain knowledge is a plus"],
      skills: ["Product management", "Machine learning", "Stakeholder management", "Roadmapping"],
    },
    master: {
      title: "Master's in Bioinformatics",
      summary: "Master's program in bioinformatics (genomics, algorithms, machine learning for biology), admission based on your application.",
      requirements: ["Bachelor's degree in computer science, biology or mathematics", "Programming basics (Python)", "English at B2 level"],
      skills: ["Python", "Statistics", "Molecular biology basics"],
      requiredDocuments: ["CV", "Cover letter", "Transcripts (last two years)", "2 recommendation letters", "English language certificate (B2)"],
      details: {
        department: "Faculty of Life Sciences",
        level: "Master's (2 years)",
        entryYear: "September 2027",
        duration: "2 years",
        teachingLanguage: "French and English",
        languageRequirement: "English B2 (TOEIC 785 or equivalent)",
        tuitionFees: "≈ €250 per year",
        subjects: ["Genomics", "Algorithms", "Machine learning for biology", "Structural bioinformatics"],
        careerOutcomes: ["Bioinformatician", "Data scientist in biotech", "PhD"],
      },
      contactRole: "Head of the master's program",
      contactOpportunityRole: "Program director",
    },
    epfl: {
      summary: "Two-year Master of Science with a focus on bioinformatics and computational biology.",
      requirements: ["Bachelor's in life sciences, computer science or engineering", "English C1"],
      details: { entryYear: "September 2027", duration: "2 years", teachingLanguage: "English", languageRequirement: "English C1", tuitionFees: "CHF 730 per semester" },
    },
    doctolib: { sourceDetail: "Referred by Thomas (former colleague)" },
    owkin: { salaryText: "€65–75k" },
    datadog: { title: "Software Engineer, Product Analytics" },
    sanofi: { title: "VIE Data Engineer, Digital", sourceDetail: "Business France (Mon Volontariat International)", duration: "24 months", languages: ["English"] },
  },
  interviews: {
    recruiterRole: "Recruiter",
    managerRole: "Engineering Manager",
    hrFeedback: "Good conversation: motivation, background, salary expectations (within the range). Next step: technical interview.",
    techPreparation: "## Projects to present\n- Remote patient monitoring platform (Node.js + PostgreSQL)\n- AI feature for sorting documents\n\n## Topics to review\n- Distributed systems: message queues, idempotency\n- API design",
    questions: [
      { question: "Tell me about a production incident you solved.", answer: "STAR: job queue outage, diagnosis, idempotent fix, post-mortem." },
      { question: "How would you design a notification system at scale?", answer: null },
      { question: "How does the team handle technical debt?", answer: null },
      { question: "What does onboarding look like for a senior engineer?", answer: null },
    ],
  },
  timeline: {
    imported: "Imported (AI extraction)",
    capturedFrom: "Captured from LinkedIn.",
    created: "Opportunity created",
    applied: "Application sent",
    hrInvitation: {
      title: "Invitation to an HR interview",
      body: "Hello,\n\nThank you for applying for the Senior Software Engineer position. Would you be available for a first 30-minute call?\n\nJean Dupont, Talent Acquisition",
    },
    hrDone: { title: "HR interview done: passed", body: "Good conversation, next step: technical interview." },
    techScheduled: (when: string) => `Technical interview scheduled: ${when}`,
    rocheAck: { title: "Application received (automatic reply)", body: "Thank you for applying to Roche." },
    masterNote: { title: "Call with Dr. Laurent", body: "Profiles combining computer science and biology are welcome. Highlight the health data projects." },
    doctolibReply: { title: "Rejection", body: "We have decided to move forward with other candidates." },
    rejected: "Rejected",
    followUp: (n: number) => `Follow-up #${n} sent`,
    offer: { title: "Offer received", body: "Offer: €72k + stock options (BSPCE). Answer expected within 10 days." },
  },
  analysis: {
    summary: "Good technical match on the core stack; two requirements still need clarifying (distributed systems, Kubernetes).",
    technical: { label: "Technical match", rationale: "TypeScript, React, Node.js and PostgreSQL appear in both the posting and the profile.", gaps: ["Kubernetes (nice to have)"] },
    experience: { label: "Experience", rationale: "The posting asks for 5+ years; the profile shows 4 to 5 depending on how you count.", gaps: ["5+ years of experience (to confirm)"] },
    domain: { label: "Domain", rationale: "The exact sector isn't stated in the posting." },
    potentialGaps: ["Experience with distributed systems", "Kubernetes"],
    questionsToClarify: ["How much remote work after the probation period?", "How big is the product team?"],
    talkingPoints: ["Remote patient monitoring platform project (Node.js/PostgreSQL)", "AI feature in production"],
    caveats: ["Analysis based only on the posting and the profile you entered."],
  },
  goals: {
    applications: "20 applications this month",
    healthTech: "5 HealthTech applications",
    programs: "10 bioinformatics programs explored",
  },
  posting: {
    title: "Withings: Software Engineer, Health Data Platform",
    text: `Withings: Software Engineer, Health Data Platform
Issy-les-Moulineaux, France · Permanent contract · Hybrid (2 days of remote work per week)

About us
Withings designs connected health devices (scales, watches, blood pressure monitors) used by millions of people.

What you'll do
- Design and build the services of the health data platform
- Ensure data quality and security (GDPR, HDS)
- Work with the product and data science teams

What we're looking for
- At least 3 years of experience in backend development
- Strong skills in Python or Go, and PostgreSQL
- Experience with event-driven architectures (Kafka)
- Professional English

Nice to have
- Knowledge of health standards (HL7, FHIR)
- Experience with Kubernetes

Salary: €55,000 – €68,000 gross per year depending on experience.
Applications close on 31 October.`,
    language: "en",
    summary: "Backend engineer role (permanent, hybrid) on the Withings health data platform in Issy-les-Moulineaux.",
    opportunitySummary: "Backend engineer role (permanent, hybrid) on the Withings health data platform.",
    industry: "Connected health devices",
    salaryText: "€55,000 – €68,000 gross per year depending on experience",
    responsibilities: ["Design and build the services of the health data platform", "Ensure data quality and security (GDPR, HDS)", "Work with the product and data science teams"],
    requirements: ["At least 3 years of experience in backend development", "Strong skills in Python or Go, and PostgreSQL", "Experience with event-driven architectures (Kafka)", "Professional English"],
    niceToHave: ["Knowledge of health standards (HL7, FHIR)", "Experience with Kubernetes"],
    skills: ["Backend development", "Event-driven architecture"],
    benefits: ["2 days of remote work per week"],
    questionsToClarify: ["Does the 31 October deadline refer to this year?", "How big is the platform team?"],
    evidence: {
      organization: "Withings: Software Engineer, Health Data Platform",
      place: "Issy-les-Moulineaux, France",
      remote: "Hybrid (2 days of remote work per week)",
      contract: "Permanent contract",
      experience: "At least 3 years of experience in backend development",
      salary: "€55,000 – €68,000 gross per year depending on experience",
      industry: "connected health devices",
      technologies: "Strong skills in Python or Go, and PostgreSQL",
      requirements: "What we're looking for",
    },
    warning: "\"Applications close on 31 October\": the year isn't given. Deadline left empty, to confirm.",
  },
  move: {
    title: "Moving to Paris",
    workAddress: "Boulevard Montmartre, 75009 Paris",
    incomeNote: "Net salary from the Owkin offer",
    lines: { phone: "Phone and internet", sport: "Climbing", leisure: "Going out and extras", insurance: "Home insurance" },
    oneOff: { deposit: "Deposit", moving: "Moving van", furniture: "Small furniture" },
    places: { gym: "Climbing gym", station: "Gare de Lyon" },
    listings: {
      canal: "Furnished studio, Canal Saint-Martin",
      gareEst: "Studio near Gare de l'Est",
      belleville: "Coliving room, Belleville",
      montreuil: "Flatshare with a garden, Montreuil",
      republique: "Bright one-bedroom flat, République",
      oberkampf: "Studio on Rue Oberkampf",
    },
    agency: "Agence du Canal",
    canalNotes: "Visit with the agency. Ask whether the deposit can be paid in two parts.",
    chargesInclude: ["Electricity", "Internet", "Cleaning of shared areas"],
    booking: {
      cancellation: "Free cancellation up to 14 days before arrival. After that, the first payment is not refunded.",
      request: { title: "Send the booking request", detail: "Pick your dates and introduce yourself in a few lines. Nothing is paid until the team accepts.", quote: "Send your request, the team answers within 48 hours." },
      firstPayment: { title: "First payment on acceptance", detail: "Half of the first month, charged by the platform as soon as the team accepts.", when: "on acceptance" },
      call: { title: "Welcome call", detail: "The team calls you to get to know you and explain the arrival: keys, house rules, housemates.", when: "in the week after acceptance" },
      secondPayment: { title: "Second payment", detail: "The rest of the first month, on the platform." },
      deposit: { title: "Deposit", detail: "Sent straight to the landlord, given back at the end of the stay minus any damage.", when: "before move-in" },
      moveIn: { title: "Move-in", detail: "Keys handed over and check-in inventory with the team." },
      rent: { title: "Monthly rent", detail: "All included: electricity, internet, cleaning of shared areas.", when: "on the 1st of each month" },
      moveOut: { title: "Move-out and check-out inventory", detail: "The deposit is given back after the check-out inventory.", when: "at the end of the stay (3 months minimum)" },
    },
    procedures: {
      insurance: { title: "Home insurance", summary: "A certificate is often asked for when the keys are handed over.", steps: ["Compare two or three offers", "Sign up", "Send the certificate for the chosen home"] },
      address: {
        title: "Change of address",
        summary: "Once there, give the new address to the public services, the bank and the employer.",
        steps: ["Give the new address to the public services (tax, family allowance, health insurance)", "Tell the bank and the employer", "Have the mail forwarded for a few months if needed"],
      },
    },
    trips: {
      outbound: {
        title: "Getting there: Lyon → Paris",
        notes: "Two suitcases and a backpack, the rest goes with the van. Sample prices: check them on SNCF Connect before booking.",
        tgv: { title: "TGV INOUI direct", summary: "The fastest, at the capped price of the Carte Avantage Jeune.", pros: ["The fastest", "A train almost every hour"], cons: ["Dearer without the card"], priceNote: "with the Carte Avantage Jeune", frequency: "almost every hour", bookingNote: "Coach 14, seat 52" },
        ouigo: { title: "OUIGO direct", summary: "The low-cost TGV of SNCF, from the same station.", pros: ["Often cheaper than TGV INOUI"], cons: ["One bag and a small bag included, the others are extra"], priceNote: "depending on the day and time", frequency: "6 to 8 a day" },
        classic: { title: "OUIGO Train Classique via Dijon", summary: "A classic train that goes through Dijon, no change: 2 h 30 longer, but the cheapest.", pros: ["The cheapest", "No change"], cons: ["2 h 30 longer", "2 to 3 trains a day"], priceNote: "depending on the day and time", frequency: "2 to 3 a day" },
        bus: { title: "Direct coach", summary: "By long-distance coach, from bus station to bus station.", pros: ["One suitcase in the hold included"], cons: ["More than 6 hours on the road"], priceNote: "depending on the day and time", frequency: "about ten a day" },
        carpool: { title: "Carpooling", summary: "With a driver making the trip that day.", pros: ["Often cheaper than the train"], cons: ["Little room for luggage"], excluded: "Too much luggage for carpooling", frequency: "depending on the drivers" },
      },
      weekends: {
        title: "Weekends in Lyon",
        frequency: "every other weekend",
        tgv: { title: "TGV INOUI", summary: "Paris Gare de Lyon → Lyon Part-Dieu, on Friday evening.", pros: ["The fastest"], cons: [], priceNote: "with the Carte Avantage Jeune", frequency: "almost every hour" },
        ouigo: { title: "OUIGO", summary: "Cheaper when booked early.", pros: ["Cheaper booked early"], cons: ["Limited luggage"], priceNote: "depending on the day and time", frequency: "6 to 8 a day" },
      },
      cards: {
        avantage: { name: "Carte Avantage Jeune", validity: "1 year", benefit: "Capped prices on TGV INOUI and Intercités, and 30% off the other fares", eligibility: "12 to 27 years old" },
        maxJeune: { name: "MAX JEUNE", validity: "monthly subscription", benefit: "TGV INOUI and Intercités trips at €0, booked in advance, subject to availability", eligibility: "16 to 27 years old", note: "€79 a month, to compare with four trips a month at the Carte Avantage price." },
      },
    },
  },
};

const CONTENT: Record<Locale, DemoContent> = { fr, en };

/** The demo text in a language. */
export function demoContent(locale: Locale): DemoContent {
  return CONTENT[locale] ?? fr;
}
