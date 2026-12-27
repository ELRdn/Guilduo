import type { SupportedLocale } from "../../../i18n.ts";

export interface StoryCopy {
  readonly product: string;
  readonly club: string;
  readonly guild: string;
  readonly agents: readonly [
    { readonly displayName: string; readonly role: string },
    { readonly displayName: string; readonly role: string },
    { readonly displayName: string; readonly role: string },
  ];
  readonly tasks: {
    readonly headline: { readonly title: string; readonly notes: string };
    readonly invitation: { readonly title: string; readonly notes: string };
    readonly shelfSearch: { readonly title: string; readonly notes: string };
    readonly feedback: { readonly title: string };
    readonly nextBook: { readonly title: string };
  };
  readonly review: {
    readonly headlineChoice: {
      readonly title: string;
      readonly reason: string;
      readonly checkTarget: string;
      readonly options: readonly [string, string];
    };
    readonly invitation: {
      readonly title: string;
      readonly reason: string;
      readonly checkTarget: string;
    };
  };
  readonly rooms: {
    readonly editorial: { readonly name: string; readonly topic: string };
    readonly development: { readonly name: string; readonly topic: string };
    readonly bookClub: { readonly name: string; readonly topic: string };
  };
  readonly posts: {
    readonly invitationReady: string;
    readonly authorSearch: string;
    readonly favoritePassages: string;
    readonly oneStepLess: string;
    readonly headlineDrafts: string;
  };
  readonly knowledge: {
    readonly decision: {
      readonly title: string;
      readonly content: string;
      readonly source: string;
      readonly reason: string;
    };
    readonly finding: {
      readonly title: string;
      readonly content: string;
      readonly reason: string;
    };
  };
  readonly note: { readonly title: string; readonly body: string };
}

const ja: StoryCopy = {
  product: "読書ノート",
  club: "週末の読書会",
  guild: "しおり編集部",
  agents: [
    { displayName: "シアン", role: "開発" },
    { displayName: "レイ", role: "編集" },
    { displayName: "ノア", role: "リサーチ" },
  ],
  tasks: {
    headline: {
      title: "紹介ページの見出しを決める",
      notes: "読んだ本と、心に残った一節を記録するアプリの紹介文です。",
    },
    invitation: {
      title: "読書会の案内を仕上げる",
      notes: "土曜の朝、一冊を持ち寄って好きな一節を紹介します。",
    },
    shelfSearch: {
      title: "本棚の検索をスマホで試す",
      notes: "タイトルの一部や著者名で本を探し、探していた本が先頭に来るかを確認する。",
    },
    feedback: { title: "先行体験の感想をまとめる" },
    nextBook: { title: "次の一冊の候補を集める" },
  },
  review: {
    headlineChoice: {
      title: "どちらの見出しで進めますか？",
      reason: "紹介ページの冒頭に置く言葉を2案に絞りました。",
      checkTarget: "初めて読む人に、どちらが伝わりやすいですか？",
      options: [
        "心に残った一節を、いつでも手元に。",
        "読んだ本を、あなただけの一冊に。",
      ],
    },
    invitation: {
      title: "読書会の案内を確認してください",
      reason: "初参加の方にも持ち物がわかるように、案内を短くしました。",
      checkTarget: "土曜10時に図書室で集合。好きな本を一冊ご持参ください。見学だけでも歓迎です。",
    },
  },
  rooms: {
    editorial: { name: "編集室", topic: "読書ノートの公開準備" },
    development: { name: "開発", topic: "実装と動作確認" },
    bookClub: { name: "読書会", topic: "次回のテーマと案内" },
  },
  posts: {
    invitationReady: "土曜の読書会の案内を短くしました。受信トレイでご確認ください。",
    authorSearch: "著者名でも検索できるようにしました。スマホでの確認をお願いします。",
    favoritePassages: "体験会でいちばん好評だったのは、好きな一節を後から読み返せることでした。",
    oneStepLess: "本の詳細から一節を開くまでの手順も、一つ減らしました。",
    headlineDrafts: "その感想をもとに見出しを2案作りました。どちらで進めましょう？",
  },
  knowledge: {
    decision: {
      title: "記録するのは一冊と一節から",
      content: "最初の画面では、本のタイトルと心に残った一節だけを尋ねる。感想や星の評価は任意にする。",
      source: "体験会の振り返り",
      reason: "読み終わった直後に短時間で記録できるようにする。",
    },
    finding: {
      title: "検索対象はタイトルと著者名",
      content: "本棚はタイトルの一部と著者名のどちらでも検索できる。",
      reason: "スマホ版の確認項目に含める。",
    },
  },
  note: {
    title: "次の読書会で聞きたいこと",
    body: "お気に入りの一節は、いつ読み返しますか？\n\n自分用のメモ：帰りに図書館へ寄る。",
  },
};

const en: StoryCopy = {
  product: "Reading journal",
  club: "Weekend book club",
  guild: "Bookmark Studio",
  agents: [
    { displayName: "Cyan", role: "Engineering" },
    { displayName: "Rei", role: "Editor" },
    { displayName: "Noa", role: "Research" },
  ],
  tasks: {
    headline: {
      title: "Choose a headline",
      notes: "A journal for books and the lines you want to remember.",
    },
    invitation: {
      title: "Finish the invitation",
      notes: "Bring a favorite book and share one passage on Saturday morning.",
    },
    shelfSearch: {
      title: "Try shelf search on a phone",
      notes: "Try part of a title or an author and check the first result.",
    },
    feedback: { title: "Summarize reader feedback" },
    nextBook: { title: "Collect ideas for the next book" },
  },
  review: {
    headlineChoice: {
      title: "Which headline should we use?",
      reason: "I narrowed the opening line down to two options.",
      checkTarget: "Which one is clearer for a new reader?",
      options: [
        "Keep your favorite lines close.",
        "Turn your reading into a book of your own.",
      ],
    },
    invitation: {
      title: "Review the book club invitation",
      reason: "I simplified the invitation for first-time visitors.",
      checkTarget: "Meet in the library on Saturday at 10 am. Bring one book you love. Visitors are welcome.",
    },
  },
  rooms: {
    editorial: { name: "Editorial", topic: "Preparing the reading journal for launch" },
    development: { name: "Development", topic: "Implementation and testing" },
    bookClub: { name: "Book club", topic: "Next meeting and invitation" },
  },
  posts: {
    invitationReady: "The shorter invitation is ready for review in your inbox.",
    authorSearch: "Search now accepts author names. Please try it on a phone.",
    favoritePassages: "Readers liked being able to revisit their favorite passages.",
    oneStepLess: "I also removed one step from opening a saved passage.",
    headlineDrafts: "I drafted two headlines using that feedback. Which should we use?",
  },
  knowledge: {
    decision: {
      title: "Start with one book and one passage",
      content: "Ask only for a book title and a favorite passage. Comments and ratings are optional.",
      source: "Reader interviews",
      reason: "Make it easy to save a line just after reading.",
    },
    finding: {
      title: "Search titles and authors",
      content: "Find a book by part of its title or by author.",
      reason: "Include this in mobile checks.",
    },
  },
  note: {
    title: "Questions for the book club",
    body: "When do you revisit a favorite passage?\n\nPersonal reminder: stop at the library.",
  },
};

const es: StoryCopy = {
  product: "Diario de lectura",
  club: "Club de lectura de fin de semana",
  guild: "Estudio Marcapáginas",
  agents: [
    { displayName: "Cyan", role: "Desarrollo" },
    { displayName: "Rei", role: "Edición" },
    { displayName: "Noa", role: "Investigación" },
  ],
  tasks: {
    headline: {
      title: "Elegir el titular de la página de presentación",
      notes: "Texto de presentación de una aplicación para registrar los libros que lees y los pasajes que te marcaron.",
    },
    invitation: {
      title: "Terminar la invitación al club de lectura",
      notes: "El sábado por la mañana, trae un libro y comparte tu pasaje favorito.",
    },
    shelfSearch: {
      title: "Probar la búsqueda del estante en el móvil",
      notes: "Busca un libro por parte del título o por el autor y comprueba que aparezca primero.",
    },
    feedback: { title: "Resumir los comentarios de los lectores" },
    nextBook: { title: "Reunir ideas para el próximo libro" },
  },
  review: {
    headlineChoice: {
      title: "¿Con qué titular seguimos?",
      reason: "He reducido a dos opciones la frase inicial de la página de presentación.",
      checkTarget: "¿Cuál se entiende mejor para alguien que lo lee por primera vez?",
      options: [
        "Ten siempre a mano tus pasajes favoritos.",
        "Convierte tus lecturas en un libro solo tuyo.",
      ],
    },
    invitation: {
      title: "Revisa la invitación al club de lectura",
      reason: "He simplificado la invitación para que quienes vienen por primera vez sepan qué traer.",
      checkTarget: "Nos vemos el sábado a las 10 en la biblioteca. Trae un libro que te guste. También puedes venir solo a mirar.",
    },
  },
  rooms: {
    editorial: { name: "Redacción", topic: "Preparando el diario de lectura para su lanzamiento" },
    development: { name: "Desarrollo", topic: "Implementación y pruebas" },
    bookClub: { name: "Club de lectura", topic: "Próxima sesión e invitación" },
  },
  posts: {
    invitationReady: "He acortado la invitación al club de lectura del sábado. Revísala en tu bandeja de entrada.",
    authorSearch: "La búsqueda ya acepta nombres de autores. Pruébala en el móvil.",
    favoritePassages: "Lo que más gustó en la sesión de prueba fue poder releer más tarde los pasajes favoritos.",
    oneStepLess: "También he quitado un paso para abrir un pasaje guardado desde los detalles del libro.",
    headlineDrafts: "Con esos comentarios preparé dos propuestas de titular. ¿Con cuál seguimos?",
  },
  knowledge: {
    decision: {
      title: "Empieza por un libro y un pasaje",
      content: "En la primera pantalla, pide solo el título del libro y un pasaje favorito. Los comentarios y las valoraciones con estrellas son opcionales.",
      source: "Entrevistas con lectores",
      reason: "Facilitar que se guarde una frase justo después de leer.",
    },
    finding: {
      title: "Buscar por título y autor",
      content: "El estante permite buscar por parte del título o por el nombre del autor.",
      reason: "Incluir esto en las comprobaciones del móvil.",
    },
  },
  note: {
    title: "Preguntas para el próximo club de lectura",
    body: "¿Cuándo vuelves a leer tu pasaje favorito?\n\nNota personal: pasar por la biblioteca al volver.",
  },
};

const ptBR: StoryCopy = {
  product: "Diário de leitura",
  club: "Clube de leitura de fim de semana",
  guild: "Estúdio de Marcadores de Página",
  agents: [
    { displayName: "Cyan", role: "Desenvolvimento" },
    { displayName: "Rei", role: "Edição" },
    { displayName: "Noa", role: "Pesquisa" },
  ],
  tasks: {
    headline: {
      title: "Escolher o título da página de apresentação",
      notes: "Texto de apresentação de um aplicativo para registrar os livros que você leu e os trechos que ficaram com você.",
    },
    invitation: {
      title: "Finalizar o convite do clube de leitura",
      notes: "No sábado de manhã, traga um livro e compartilhe seu trecho favorito.",
    },
    shelfSearch: {
      title: "Testar a busca da estante no celular",
      notes: "Procure um livro por parte do título ou pelo autor e confira se ele aparece no topo dos resultados.",
    },
    feedback: { title: "Resumir os comentários dos leitores" },
    nextBook: { title: "Reunir ideias para o próximo livro" },
  },
  review: {
    headlineChoice: {
      title: "Qual título devemos usar?",
      reason: "Reduzi a duas opções a frase de abertura da página de apresentação.",
      checkTarget: "Qual deles é mais claro para quem está lendo pela primeira vez?",
      options: [
        "Tenha sempre por perto seus trechos favoritos.",
        "Transforme suas leituras em um livro só seu.",
      ],
    },
    invitation: {
      title: "Revise o convite do clube de leitura",
      reason: "Simplifiquei o convite para que quem vem pela primeira vez saiba o que levar.",
      checkTarget: "Encontro no sábado às 10h na biblioteca. Traga um livro de que você goste. Quem quiser apenas assistir também pode vir.",
    },
  },
  rooms: {
    editorial: { name: "Redação", topic: "Preparando o diário de leitura para o lançamento" },
    development: { name: "Desenvolvimento", topic: "Implementação e testes" },
    bookClub: { name: "Clube de leitura", topic: "Próximo encontro e convite" },
  },
  posts: {
    invitationReady: "Deixei o convite do clube de leitura de sábado mais curto. Confira na sua caixa de entrada.",
    authorSearch: "A busca agora aceita nomes de autores. Teste no celular.",
    favoritePassages: "O que mais agradou na sessão de teste foi poder reler os trechos favoritos mais tarde.",
    oneStepLess: "Também removi uma etapa para abrir um trecho salvo a partir dos detalhes do livro.",
    headlineDrafts: "Com base nesses comentários, criei duas opções de título. Qual delas usamos?",
  },
  knowledge: {
    decision: {
      title: "Comece com um livro e um trecho",
      content: "Na primeira tela, peça apenas o título do livro e um trecho favorito. Comentários e avaliações com estrelas são opcionais.",
      source: "Entrevistas com leitores",
      reason: "Facilitar o registro de uma frase logo após a leitura.",
    },
    finding: {
      title: "Buscar por título e autor",
      content: "A estante permite buscar por parte do título ou pelo nome do autor.",
      reason: "Incluir isso nas verificações do celular.",
    },
  },
  note: {
    title: "Perguntas para o próximo clube de leitura",
    body: "Quando você relê seu trecho favorito?\n\nLembrete pessoal: passar na biblioteca na volta.",
  },
};

const fr: StoryCopy = {
  product: "Carnet de lecture",
  club: "Club de lecture du week-end",
  guild: "Atelier Marque-page",
  agents: [
    { displayName: "Cyan", role: "Développement" },
    { displayName: "Rei", role: "Édition" },
    { displayName: "Noa", role: "Recherche" },
  ],
  tasks: {
    headline: {
      title: "Choisir le titre de la page de présentation",
      notes: "Texte de présentation d’une application pour noter les livres lus et les passages qui vous ont marqué.",
    },
    invitation: {
      title: "Finaliser l’invitation au club de lecture",
      notes: "Le samedi matin, apportez un livre et partagez votre passage préféré.",
    },
    shelfSearch: {
      title: "Tester la recherche de la bibliothèque sur mobile",
      notes: "Recherchez un livre par une partie du titre ou par l’auteur et vérifiez qu’il arrive en premier.",
    },
    feedback: { title: "Synthétiser les retours des lecteurs" },
    nextBook: { title: "Rassembler des idées pour le prochain livre" },
  },
  review: {
    headlineChoice: {
      title: "Quel titre retenir ?",
      reason: "J’ai retenu deux propositions pour la phrase d’ouverture de la page de présentation.",
      checkTarget: "Laquelle est la plus claire pour une personne qui découvre le texte ?",
      options: [
        "Gardez toujours vos passages préférés à portée de main.",
        "Faites de vos lectures un livre qui n’appartient qu’à vous.",
      ],
    },
    invitation: {
      title: "Vérifiez l’invitation au club de lecture",
      reason: "J’ai simplifié l’invitation pour que les personnes qui viennent pour la première fois sachent quoi apporter.",
      checkTarget: "Rendez-vous samedi à 10 h à la bibliothèque. Apportez un livre que vous aimez. Les personnes qui souhaitent simplement venir observer sont les bienvenues.",
    },
  },
  rooms: {
    editorial: { name: "Rédaction", topic: "Préparer le carnet de lecture pour le lancement" },
    development: { name: "Développement", topic: "Implémentation et tests" },
    bookClub: { name: "Club de lecture", topic: "Prochaine séance et invitation" },
  },
  posts: {
    invitationReady: "J’ai raccourci l’invitation au club de lecture du samedi. Vous pouvez la consulter dans votre boîte de réception.",
    authorSearch: "La recherche accepte désormais les noms d’auteurs. Merci de la tester sur mobile.",
    favoritePassages: "Lors de la séance d’essai, ce qui a le plus plu était de pouvoir relire plus tard ses passages préférés.",
    oneStepLess: "J’ai aussi supprimé une étape pour ouvrir un passage enregistré depuis la fiche du livre.",
    headlineDrafts: "À partir de ces retours, j’ai rédigé deux propositions de titre. Laquelle choisir ?",
  },
  knowledge: {
    decision: {
      title: "Commencer par un livre et un passage",
      content: "Sur le premier écran, demander uniquement le titre du livre et un passage préféré. Les commentaires et les notes par étoiles sont facultatifs.",
      source: "Entretiens avec des lecteurs",
      reason: "Permettre d’enregistrer une phrase juste après la lecture.",
    },
    finding: {
      title: "Rechercher par titre et auteur",
      content: "La bibliothèque permet de chercher par une partie du titre ou par le nom de l’auteur.",
      reason: "À inclure dans les vérifications sur mobile.",
    },
  },
  note: {
    title: "Questions pour le prochain club de lecture",
    body: "Quand relisez-vous votre passage préféré ?\n\nNote personnelle : passer à la bibliothèque en rentrant.",
  },
};

const de: StoryCopy = {
  product: "Lesetagebuch",
  club: "Wochenend-Lesekreis",
  guild: "Lesezeichen-Studio",
  agents: [
    { displayName: "Cyan", role: "Entwicklung" },
    { displayName: "Rei", role: "Redaktion" },
    { displayName: "Noa", role: "Recherche" },
  ],
  tasks: {
    headline: {
      title: "Überschrift für die Vorstellungsseite wählen",
      notes: "Vorstellungstext einer App, mit der du gelesene Bücher und die Sätze, die dir geblieben sind, festhalten kannst.",
    },
    invitation: {
      title: "Einladung zum Lesekreis fertigstellen",
      notes: "Am Samstagmorgen bringst du ein Lieblingsbuch mit und stellst eine Lieblingsstelle vor.",
    },
    shelfSearch: {
      title: "Regalsuche auf dem Smartphone testen",
      notes: "Suche nach einem Teil des Titels oder nach dem Autor und prüfe, ob das gesuchte Buch ganz oben steht.",
    },
    feedback: { title: "Rückmeldungen aus dem Vorabtest zusammenfassen" },
    nextBook: { title: "Ideen für das nächste Buch sammeln" },
  },
  review: {
    headlineChoice: {
      title: "Welche Überschrift sollen wir verwenden?",
      reason: "Ich habe die Eröffnungszeile für die Vorstellungsseite auf zwei Vorschläge reduziert.",
      checkTarget: "Welche ist für neue Leserinnen und Leser verständlicher?",
      options: [
        "Lieblingsstellen immer griffbereit.",
        "Mach aus deiner Lektüre dein ganz persönliches Buch.",
      ],
    },
    invitation: {
      title: "Prüfe die Einladung zum Lesekreis",
      reason: "Ich habe die Einladung gekürzt, damit auch Neue wissen, was sie mitbringen sollen.",
      checkTarget: "Treffpunkt am Samstag um 10 Uhr in der Bibliothek. Bring ein Buch mit, das du magst. Wer nur zuschauen möchte, ist ebenfalls willkommen.",
    },
  },
  rooms: {
    editorial: { name: "Redaktion", topic: "Lesetagebuch für den Start vorbereiten" },
    development: { name: "Entwicklung", topic: "Umsetzung und Tests" },
    bookClub: { name: "Lesekreis", topic: "Nächstes Treffen und Einladung" },
  },
  posts: {
    invitationReady: "Ich habe die Einladung zum Samstags-Lesekreis gekürzt. Du findest sie in deinem Posteingang.",
    authorSearch: "Die Suche berücksichtigt jetzt auch Autorennamen. Bitte teste sie auf dem Smartphone.",
    favoritePassages: "Bei der Testveranstaltung kam am besten an, dass man Lieblingsstellen später noch einmal lesen kann.",
    oneStepLess: "Außerdem habe ich einen Schritt beim Öffnen einer gespeicherten Stelle über die Buchdetails entfernt.",
    headlineDrafts: "Auf Basis dieser Rückmeldungen habe ich zwei Überschriften entworfen. Welche sollen wir nehmen?",
  },
  knowledge: {
    decision: {
      title: "Mit einem Buch und einer Stelle beginnen",
      content: "Auf dem ersten Bildschirm nur nach Buchtitel und einer Lieblingsstelle fragen. Kommentare und Sternebewertungen sind optional.",
      source: "Leserinterviews",
      reason: "Ermöglichen, direkt nach dem Lesen eine Stelle festzuhalten.",
    },
    finding: {
      title: "Nach Titel und Autor suchen",
      content: "Im Regal kann nach einem Teil des Titels oder nach dem Autor gesucht werden.",
      reason: "In die Prüfungen für das Smartphone aufnehmen.",
    },
  },
  note: {
    title: "Fragen für den nächsten Lesekreis",
    body: "Wann liest du deine Lieblingsstelle noch einmal?\n\nPersönliche Notiz: auf dem Rückweg in der Bibliothek vorbeischauen.",
  },
};

const ko: StoryCopy = {
  product: "독서 노트",
  club: "주말 독서 모임",
  guild: "책갈피 스튜디오",
  agents: [
    { displayName: "시안", role: "개발" },
    { displayName: "레이", role: "편집" },
    { displayName: "노아", role: "리서치" },
  ],
  tasks: {
    headline: {
      title: "소개 페이지 제목 정하기",
      notes: "읽은 책과 마음에 남은 문장을 기록하는 앱 소개 문구입니다.",
    },
    invitation: {
      title: "독서 모임 안내문 마무리하기",
      notes: "토요일 아침에 좋아하는 책 한 권을 가져와 인상 깊은 문장을 소개합니다.",
    },
    shelfSearch: {
      title: "스마트폰에서 책장 검색 테스트하기",
      notes: "제목 일부나 저자명으로 책을 찾아, 찾던 책이 맨 위에 나오는지 확인합니다.",
    },
    feedback: { title: "사전 체험 후기 정리하기" },
    nextBook: { title: "다음 책 후보 모으기" },
  },
  review: {
    headlineChoice: {
      title: "어떤 제목으로 진행할까요?",
      reason: "소개 페이지 첫 문장을 두 가지 안으로 좁혔습니다.",
      checkTarget: "처음 읽는 사람에게 어떤 제목이 더 잘 전달되나요?",
      options: [
        "마음에 남은 문장을 언제나 곁에.",
        "읽은 책을 나만의 한 권으로.",
      ],
    },
    invitation: {
      title: "독서 모임 안내문을 확인해 주세요",
      reason: "처음 참여하는 분도 준비물을 알 수 있도록 안내문을 짧게 다듬었습니다.",
      checkTarget: "토요일 10시에 도서실에서 만나요. 좋아하는 책 한 권을 가져오세요. 구경만 하셔도 환영합니다.",
    },
  },
  rooms: {
    editorial: { name: "편집실", topic: "독서 노트 출시 준비" },
    development: { name: "개발", topic: "구현 및 동작 확인" },
    bookClub: { name: "독서 모임", topic: "다음 모임 주제와 안내" },
  },
  posts: {
    invitationReady: "토요일 독서 모임 안내문을 짧게 다듬었습니다. 받은편지함에서 확인해 주세요.",
    authorSearch: "이제 저자명으로도 검색할 수 있습니다. 스마트폰에서 확인해 주세요.",
    favoritePassages: "체험회에서 가장 반응이 좋았던 점은 좋아하는 문장을 나중에 다시 읽을 수 있다는 것이었습니다.",
    oneStepLess: "책 상세 화면에서 저장한 문장을 여는 단계도 하나 줄였습니다.",
    headlineDrafts: "그 후기를 바탕으로 제목 두 가지를 만들었습니다. 어떤 것으로 진행할까요?",
  },
  knowledge: {
    decision: {
      title: "한 권의 책과 한 문장부터 기록하기",
      content: "첫 화면에서는 책 제목과 마음에 남은 문장만 묻습니다. 감상이나 별점은 선택 사항으로 둡니다.",
      source: "독자 인터뷰",
      reason: "읽고 난 직후 짧은 시간에 기록할 수 있게 합니다.",
    },
    finding: {
      title: "제목과 저자명으로 검색",
      content: "책장에서는 제목 일부나 저자명 어느 쪽으로도 검색할 수 있습니다.",
      reason: "스마트폰 버전 확인 항목에 포함합니다.",
    },
  },
  note: {
    title: "다음 독서 모임에서 묻고 싶은 것",
    body: "좋아하는 문장은 언제 다시 읽나요?\n\n개인 메모: 돌아가는 길에 도서관에 들르기.",
  },
};

const zhHans: StoryCopy = {
  product: "阅读笔记",
  club: "周末读书会",
  guild: "书签工作室",
  agents: [
    { displayName: "赛安", role: "开发" },
    { displayName: "蕾伊", role: "编辑" },
    { displayName: "诺娅", role: "研究" },
  ],
  tasks: {
    headline: {
      title: "确定介绍页的标题",
      notes: "这是一款记录读过的书和难忘段落的应用的介绍文案。",
    },
    invitation: {
      title: "完成读书会邀请函",
      notes: "周六早上带一本喜欢的书，分享一段喜欢的文字。",
    },
    shelfSearch: {
      title: "在手机上测试书架搜索",
      notes: "用书名的一部分或作者名查找图书，确认要找的书排在第一位。",
    },
    feedback: { title: "整理先行体验的反馈" },
    nextBook: { title: "收集下一本书的候选书目" },
  },
  review: {
    headlineChoice: {
      title: "采用哪个标题？",
      reason: "我把介绍页开头的文案缩小到了两个方案。",
      checkTarget: "对第一次阅读的人来说，哪一个更容易理解？",
      options: [
        "让难忘的段落，随时陪在身边。",
        "把读过的书，变成只属于你的一本。",
      ],
    },
    invitation: {
      title: "请确认读书会邀请函",
      reason: "为了让第一次参加的人也能看清需要带什么，我把邀请函写得更简短了。",
      checkTarget: "周六上午10点在图书室集合。请带一本你喜欢的书。只来旁听也欢迎。",
    },
  },
  rooms: {
    editorial: { name: "编辑室", topic: "准备发布阅读笔记" },
    development: { name: "开发", topic: "实现与功能验证" },
    bookClub: { name: "读书会", topic: "下次主题与邀请函" },
  },
  posts: {
    invitationReady: "我把周六读书会的邀请函写得更简短了，请在收件箱中查看。",
    authorSearch: "现在也可以按作者名搜索了，请在手机上确认一下。",
    favoritePassages: "体验会上最受好评的是，之后还能重读喜欢的段落。",
    oneStepLess: "从图书详情打开已保存段落的步骤也减少了一步。",
    headlineDrafts: "根据这些反馈，我拟了两个标题方案。我们采用哪一个？",
  },
  knowledge: {
    decision: {
      title: "从一本书、一段文字开始记录",
      content: "首个页面只询问书名和一段难忘的文字，感想和星级评分设为选填。",
      source: "读者访谈",
      reason: "让人读完后能马上花很短时间记录下来。",
    },
    finding: {
      title: "可按书名和作者名搜索",
      content: "书架支持按书名的一部分或作者名搜索。",
      reason: "纳入手机版的确认项目。",
    },
  },
  note: {
    title: "想在下次读书会上问的问题",
    body: "你会在什么时候重读喜欢的段落？\n\n个人备忘：回去时顺路去图书馆。",
  },
};

const ru: StoryCopy = {
  product: "Дневник чтения",
  club: "Книжный клуб выходного дня",
  guild: "Студия «Закладка»",
  agents: [
    { displayName: "Сиан", role: "Разработка" },
    { displayName: "Рэй", role: "Редактура" },
    { displayName: "Ноа", role: "Исследования" },
  ],
  tasks: {
    headline: {
      title: "Выбрать заголовок для страницы презентации",
      notes: "Текст для презентации приложения, в котором можно записывать прочитанные книги и запомнившиеся строки.",
    },
    invitation: {
      title: "Доработать приглашение в книжный клуб",
      notes: "В субботу утром принесите любимую книгу и поделитесь одним отрывком.",
    },
    shelfSearch: {
      title: "Проверить поиск по книжной полке на телефоне",
      notes: "Найдите книгу по части названия или по автору и проверьте, что она оказывается первой в списке.",
    },
    feedback: { title: "Обобщить отзывы первых читателей" },
    nextBook: { title: "Собрать варианты для следующей книги" },
  },
  review: {
    headlineChoice: {
      title: "Какой заголовок выбрать?",
      reason: "Я сократил(а) вступительную фразу для страницы презентации до двух вариантов.",
      checkTarget: "Какой вариант понятнее тому, кто читает впервые?",
      options: [
        "Любимые строки всегда под рукой.",
        "Превратите прочитанное в собственную книгу.",
      ],
    },
    invitation: {
      title: "Проверьте приглашение в книжный клуб",
      reason: "Я упростил(а) приглашение, чтобы новичкам было понятно, что взять с собой.",
      checkTarget: "Встречаемся в субботу в 10:00 в библиотеке. Принесите одну любимую книгу. Можно прийти просто посмотреть.",
    },
  },
  rooms: {
    editorial: { name: "Редакция", topic: "Подготовка дневника чтения к запуску" },
    development: { name: "Разработка", topic: "Реализация и проверка работы" },
    bookClub: { name: "Книжный клуб", topic: "Следующая встреча и приглашение" },
  },
  posts: {
    invitationReady: "Я сократил(а) приглашение на субботнюю встречу книжного клуба. Проверьте его во входящих.",
    authorSearch: "Теперь поиск работает и по имени автора. Пожалуйста, проверьте его на телефоне.",
    favoritePassages: "На тестовой встрече больше всего понравилась возможность позже перечитать любимые строки.",
    oneStepLess: "Я также убрал(а) один шаг при открытии сохранённого отрывка из карточки книги.",
    headlineDrafts: "На основе этих отзывов я подготовил(а) два варианта заголовка. Какой выберем?",
  },
  knowledge: {
    decision: {
      title: "Начните с одной книги и одного отрывка",
      content: "На первом экране спрашивать только название книги и любимый отрывок. Комментарии и оценки звёздами необязательны.",
      source: "Интервью с читателями",
      reason: "Дать возможность быстро записать строку сразу после чтения.",
    },
    finding: {
      title: "Поиск по названию и автору",
      content: "На книжной полке можно искать по части названия или по имени автора.",
      reason: "Включить в проверки мобильной версии.",
    },
  },
  note: {
    title: "Вопросы для следующей встречи книжного клуба",
    body: "Когда вы перечитываете любимый отрывок?\n\nЛичная заметка: зайти в библиотеку по пути домой.",
  },
};

const zhHant: StoryCopy = {
  product: "閱讀筆記",
  club: "週末讀書會",
  guild: "書籤工作室",
  agents: [
    { displayName: "賽安", role: "開發" },
    { displayName: "蕾伊", role: "編輯" },
    { displayName: "諾婭", role: "研究" },
  ],
  tasks: {
    headline: {
      title: "決定介紹頁的標題",
      notes: "這是一款記錄讀過的書與難忘段落的應用程式介紹文案。",
    },
    invitation: {
      title: "完成讀書會邀請函",
      notes: "週六早上帶一本喜歡的書，分享一段喜歡的文字。",
    },
    shelfSearch: {
      title: "在手機上測試書架搜尋",
      notes: "用書名的一部分或作者名尋找書籍，確認要找的書排在第一位。",
    },
    feedback: { title: "整理搶先體驗的回饋" },
    nextBook: { title: "收集下一本書的候選書目" },
  },
  review: {
    headlineChoice: {
      title: "要採用哪個標題？",
      reason: "我把介紹頁開頭的文案縮小到兩個方案。",
      checkTarget: "對第一次閱讀的人來說，哪一個更容易理解？",
      options: [
        "讓難忘的段落，隨時陪在身邊。",
        "把讀過的書，變成只屬於你的一本。",
      ],
    },
    invitation: {
      title: "請確認讀書會邀請函",
      reason: "為了讓第一次參加的人也能看懂要帶什麼，我把邀請函寫得更簡短了。",
      checkTarget: "週六上午10點在圖書室集合。請帶一本你喜歡的書。只來旁聽也歡迎。",
    },
  },
  rooms: {
    editorial: { name: "編輯室", topic: "準備推出閱讀筆記" },
    development: { name: "開發", topic: "實作與功能驗證" },
    bookClub: { name: "讀書會", topic: "下次主題與邀請函" },
  },
  posts: {
    invitationReady: "我把週六讀書會的邀請函寫得更簡短了，請在收件匣中查看。",
    authorSearch: "現在也可以依作者名搜尋了，請在手機上確認一下。",
    favoritePassages: "體驗會上最受好評的是，之後還能重讀喜歡的段落。",
    oneStepLess: "從書籍詳情開啟已儲存段落的步驟也減少了一步。",
    headlineDrafts: "根據這些回饋，我擬了兩個標題方案。我們要採用哪一個？",
  },
  knowledge: {
    decision: {
      title: "從一本書、一段文字開始記錄",
      content: "首個頁面只詢問書名和一段難忘的文字，感想與星級評分設為選填。",
      source: "讀者訪談",
      reason: "讓人讀完後能馬上花很短時間記錄下來。",
    },
    finding: {
      title: "可依書名和作者名搜尋",
      content: "書架支援依書名的一部分或作者名搜尋。",
      reason: "納入手機版的確認項目。",
    },
  },
  note: {
    title: "想在下次讀書會上問的問題",
    body: "你會在什麼時候重讀喜歡的段落？\n\n個人備忘：回去時順路去圖書館。",
  },
};

const STORY_COPY: Readonly<Record<SupportedLocale, StoryCopy>> = Object.freeze({
  ja, en, es, "pt-BR": ptBR, fr, de, ko, "zh-Hans": zhHans, ru, "zh-Hant": zhHant,
});

export function storyCopyFor(locale: SupportedLocale): StoryCopy {
  return STORY_COPY[locale];
}
