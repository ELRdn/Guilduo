/** Translations owned by the confirmation panel. */
import { COPY } from "./copy.ts";
import { getLocale } from "../../i18n.ts";

const ORDER = ["en", "es", "pt-BR", "fr", "de", "ko", "zh-Hans", "ru", "zh-Hant"] as const;
type Row = readonly [string, string, string, string, string, string, string, string, string];

export const REVIEW_COPY: Readonly<Record<string, Row>> = {
  "承認も必要": ["Approval also required", "También requiere aprobación", "Também exige aprovação", "Approbation requise aussi", "Freigabe ebenfalls nötig", "승인도 필요", "还需要批准", "Также нужно одобрение", "還需要批准"],
  "回答のみ": ["Answer only", "Solo respuesta", "Somente resposta", "Réponse seule", "Nur Antwort", "답변만", "仅回答", "Только ответ", "僅回答"],
  "承認が必要": ["Approval required", "Se requiere aprobación", "Aprovação necessária", "Approbation requise", "Freigabe erforderlich", "승인 필요", "需要批准", "Требуется одобрение", "需要批准"],
  "複数選択": ["Multiple choice", "Selección múltiple", "Escolha múltipla", "Choix multiple", "Mehrfachauswahl", "복수 선택", "多选", "Несколько вариантов", "多選"],
  "単一選択": ["Single choice", "Selección única", "Escolha única", "Choix unique", "Einfachauswahl", "단일 선택", "单选", "Один вариант", "單選"],
  "自由記述": ["Free text", "Texto libre", "Texto livre", "Texte libre", "Freitext", "자유 입력", "自由填写", "Свободный текст", "自由填寫"],
  "画像比較": ["Image comparison", "Comparación de imágenes", "Comparação de imagens", "Comparaison d’images", "Bildvergleich", "이미지 비교", "图片比较", "Сравнение изображений", "圖片比較"],
  "確認依頼の操作": ["Review request controls", "Controles de la solicitud", "Controles do pedido", "Contrôles de la demande", "Steuerung der Prüfanfrage", "확인 요청 조작", "确认请求操作", "Управление запросом на проверку", "確認請求操作"],
  "送信できません。下書きで保留するか、接続を確認してください。": ["Can’t send. Keep it as a draft or check the connection.", "No se puede enviar. Guarda el borrador o revisa la conexión.", "Não é possível enviar. Guarde como rascunho ou verifique a conexão.", "Envoi impossible. Gardez le brouillon ou vérifiez la connexion.", "Senden nicht möglich. Als Entwurf behalten oder Verbindung prüfen.", "보낼 수 없습니다. 초안으로 보관하거나 연결을 확인하세요.", "无法发送。请保留草稿或检查连接。", "Не удалось отправить. Сохраните черновик или проверьте подключение.", "無法傳送。請保留草稿或檢查連線。"],
  "送信できません。接続を確認してください。": ["Can’t send. Check the connection.", "No se puede enviar. Revisa la conexión.", "Não é possível enviar. Verifique a conexão.", "Envoi impossible. Vérifiez la connexion.", "Senden nicht möglich. Verbindung prüfen.", "보낼 수 없습니다. 연결을 확인하세요.", "无法发送。请检查连接。", "Не удалось отправить. Проверьте подключение.", "無法傳送。請檢查連線。"],
  "確認を開けませんでした。": ["Couldn’t open the confirmation.", "No se pudo abrir la confirmación.", "Não foi possível abrir a confirmação.", "Impossible d’ouvrir la confirmation.", "Bestätigung konnte nicht geöffnet werden.", "확인을 열 수 없습니다.", "无法打开确认。", "Не удалось открыть подтверждение.", "無法開啟確認。"],
  "候補を読み込めませんでした。": ["Couldn’t load the options.", "No se pudieron cargar las opciones.", "Não foi possível carregar as opções.", "Impossible de charger les options.", "Optionen konnten nicht geladen werden.", "항목을 불러올 수 없습니다.", "无法加载选项。", "Не удалось загрузить варианты.", "無法載入選項。"],
  "上記の項目を確認してください。": ["Check the items above.", "Revisa los campos anteriores.", "Confira os itens acima.", "Vérifiez les champs ci-dessus.", "Bitte die obigen Felder prüfen.", "위 항목을 확인하세요.", "请检查上面的项目。", "Проверьте поля выше.", "請檢查上面的專案。"],
  "画像を選択": ["Choose an image", "Elige una imagen", "Escolha uma imagem", "Choisissez une image", "Bild wählen", "이미지 선택", "选择图片", "Выберите изображение", "選擇圖片"],
  "左の画像から選ぶ": ["Choose from the image", "Elige en la imagen", "Escolha na imagem", "Choisissez dans l’image", "Im Bild auswählen", "이미지에서 선택", "从图片选择", "Выберите на изображении", "從圖片選擇"],
  "承認の範囲を確認": ["Check the approval scope", "Revisa el alcance de la aprobación", "Confira o escopo da aprovação", "Vérifiez le périmètre de l’approbation", "Freigabeumfang prüfen", "승인 범위 확인", "检查批准范围", "Проверьте объём одобрения", "檢查批准範圍"],
  "送信できません。": ["Can’t send.", "No se puede enviar.", "Não é possível enviar.", "Envoi impossible.", "Senden nicht möglich.", "보낼 수 없습니다.", "无法发送。", "Не удалось отправить.", "無法傳送。"],
  "送信内容を確認": ["Review before sending", "Revisar antes de enviar", "Revisar antes de enviar", "Vérifier avant l’envoi", "Vor dem Senden prüfen", "보내기 전에 확인", "发送前确认", "Проверить перед отправкой", "傳送前確認"],
  "判断": ["Decision", "Decisión", "Decisão", "Décision", "Entscheidung", "판단", "决定", "Решение", "決定"],
  "承認の対象 {scope}": ["Approval scope: {scope}", "Alcance de la aprobación: {scope}", "Escopo da aprovação: {scope}", "Périmètre de l’approbation : {scope}", "Freigabeumfang: {scope}", "승인 범위: {scope}", "批准范围：{scope}", "Объём одобрения: {scope}", "批准範圍：{scope}"],
  "判断の選択": ["Choose a decision", "Elegir una decisión", "Escolher uma decisão", "Choisir une décision", "Entscheidung wählen", "판단 선택", "选择决定", "Выберите решение", "選擇決定"],
  "承認する": ["Approve", "Aprobar", "Aprovar", "Approuver", "Freigeben", "승인하기", "批准", "Одобрить", "批准"],
  "回答": ["Answer", "Respuesta", "Resposta", "Réponse", "Antwort", "답변", "回答", "Ответ", "回答"],
  "候補を選んでください。": ["Choose an option.", "Elige una opción.", "Escolha uma opção.", "Choisissez une option.", "Bitte eine Option wählen.", "항목을 선택하세요.", "请选择一个选项。", "Выберите вариант.", "請選擇一個選項。"],
  "回答を入力してください。": ["Enter an answer.", "Escribe una respuesta.", "Digite uma resposta.", "Saisissez une réponse.", "Bitte eine Antwort eingeben.", "답변을 입력하세요.", "请输入回答。", "Введите ответ.", "請輸入回答。"],
  "直してほしい点を入力してください。": ["Describe what needs changing.", "Describe qué hay que cambiar.", "Descreva o que precisa mudar.", "Décrivez les modifications demandées.", "Beschreibe, was geändert werden soll.", "고쳤으면 하는 점을 입력하세요.", "请填写需要修改的地方。", "Опишите, что нужно исправить.", "請填寫需要修改的地方。"],
  "選択する件数を確認してください。": ["Check how many options are selected.", "Revisa cuántas opciones están seleccionadas.", "Confira quantas opções foram selecionadas.", "Vérifiez le nombre d’options sélectionnées.", "Prüfe die Anzahl der gewählten Optionen.", "선택한 개수를 확인하세요.", "请检查所选数量。", "Проверьте количество выбранных вариантов.", "請檢查所選數量。"],
  "コメント": ["Comment", "Comentario", "Comentário", "Commentaire", "Kommentar", "코멘트", "评论", "Комментарий", "評論"],
  "修正点": ["What to change", "Qué cambiar", "O que mudar", "À modifier", "Was ändern", "수정할 점", "需要修改的地方", "Что исправить", "需要修改的地方"],
  "必須": ["Required", "Obligatorio", "Obrigatório", "Obligatoire", "Erforderlich", "필수", "必填", "Обязательно", "必填"],
  "補足があれば入力": ["Add a note if needed", "Añade una nota si hace falta", "Adicione uma nota se precisar", "Ajoutez une note si besoin", "Bei Bedarf eine Notiz hinzufügen", "필요하면 보충을 입력하세요", "如有需要请补充", "Добавьте уточнение при необходимости", "如有需要請補充"],
  "修正する箇所と、希望の内容を入力": ["Describe what to change and how", "Describe qué cambiar y cómo", "Descreva o que mudar e como", "Décrivez quoi changer et comment", "Beschreibe, was und wie es geändert werden soll", "수정할 곳과 원하는 내용을 입력하세요", "填写修改位置和希望内容", "Опишите, что и как изменить", "填寫修改位置和希望內容"],
  "回答を入力": ["Enter an answer", "Escribe una respuesta", "Digite uma resposta", "Saisissez une réponse", "Antwort eingeben", "답변 입력", "输入回答", "Введите ответ", "輸入回答"],
  "添付": ["Attachment", "Adjunto", "Anexo", "Pièce jointe", "Anhang", "첨부", "附件", "Вложение", "附件"],
  "あり": ["Yes", "Sí", "Sim", "Oui", "Ja", "있음", "有", "Да", "有"],
  "編集に戻る": ["Back to editing", "Volver a editar", "Voltar a editar", "Retour à la modification", "Zurück zum Bearbeiten", "편집으로 돌아가기", "返回编辑", "Вернуться к редактированию", "返回編輯"],
  "宛先": ["To", "Para", "Para", "Destinataire", "An", "받는 사람", "收件人", "Кому", "收件人"],
  "送る内容": ["Sending", "Enviado", "Enviando", "Envoi", "Inhalt", "보낼 내용", "发送内容", "Отправляется", "傳送內容"],
  "選んだ項目": ["Selected options", "Opciones seleccionadas", "Opções selecionadas", "Options sélectionnées", "Gewählte Optionen", "선택한 항목", "已选项", "Выбранные варианты", "已選項"],
  "承認範囲": ["Approval scope", "Alcance de la aprobación", "Escopo da aprovação", "Périmètre de l’approbation", "Freigabeumfang", "승인 범위", "批准范围", "Объём одобрения", "批准範圍"],
  "承認しません": ["Not approved", "No aprobado", "Não aprovado", "Non approuvé", "Nicht freigegeben", "승인하지 않음", "不批准", "Не одобрено", "不批准"],
  "確認対象": ["Check target", "Objetivo de revisión", "Alvo da verificação", "Élément à vérifier", "Prüfziel", "확인 대상", "确认对象", "Что проверить", "確認物件"],
  "宛先と送信内容を確認": ["Confirm recipient and content", "Confirmar destinatario y contenido", "Confirmar destinatário e conteúdo", "Confirmer le destinataire et le contenu", "Empfänger und Inhalt bestätigen", "받는 사람과 내용 확인", "确认收件人和内容", "Подтвердить получателя и содержание", "確認收件人和內容"],
  "送信しても、作業の開始やタスクの完了は行いません。": ["Sending doesn’t start work or complete the task.", "Enviar no inicia el trabajo ni completa la tarea.", "Enviar não inicia o trabalho nem conclui a tarefa.", "L’envoi ne démarre pas le travail ni ne termine la tâche.", "Senden startet keine Arbeit und schließt die Aufgabe nicht ab.", "보내도 작업을 시작하거나 작업을 완료하지 않습니다.", "发送不会开始工作或完成任务。", "Отправка не запускает работу и не завершает задачу.", "傳送不會開始工作或完成任務。"],
  "回答だけを送ります。作業の許可は含まれません。": ["Only the answer is sent. This does not grant work permission.", "Solo se envía la respuesta. No concede permiso de trabajo.", "Apenas a resposta é enviada. Isso não concede permissão de trabalho.", "Seule la réponse est envoyée. Cela n’autorise aucun travail.", "Nur die Antwort wird gesendet. Arbeitserlaubnis ist nicht enthalten.", "답변만 보냅니다. 작업 권한은 포함되지 않습니다.", "只发送回答，不包含工作许可。", "Отправляется только ответ. Разрешение на работу не прилагается.", "只傳送回答，不包含工作許可。"],
  "承認して送る": ["Approve and send", "Aprobar y enviar", "Aprovar e enviar", "Approuver et envoyer", "Freigeben und senden", "승인하고 보내기", "批准并发送", "Одобрить и отправить", "批准併傳送"],
  "修正を依頼する": ["Request changes", "Pedir cambios", "Solicitar alterações", "Demander des modifications", "Änderungen anfragen", "수정 요청하기", "请求修改", "Запросить изменения", "請求修改"],
  "回答を送る": ["Send answer", "Enviar respuesta", "Enviar resposta", "Envoyer la réponse", "Antwort senden", "답변 보내기", "发送回答", "Отправить ответ", "傳送回答"],
  "添付画像": ["Attached image", "Imagen adjunta", "Imagem anexada", "Image jointe", "Angehängtes Bild", "첨부 이미지", "附图", "Прикреплённое изображение", "附圖"],
  "「承認する」に切り替えますか？": ["Switch to Approve?", "¿Cambiar a Aprobar?", "Mudar para Aprovar?", "Passer à Approuver ?", "Auf Freigeben umschalten?", "승인으로 전환할까요?", "切换到批准？", "Переключиться на «Одобрить»?", "切換到批准？"],
  "「直してほしい」に切り替えますか？": ["Switch to Request changes?", "¿Cambiar a Pedir cambios?", "Mudar para Solicitar alterações?", "Passer à Demander des modifications ?", "Auf Änderungen anfragen umschalten?", "수정 요청으로 전환할까요?", "切换到请求修改？", "Переключиться на «Запросить изменения»?", "切換到請求修改？"],
  "入力中のコメントと添付を破棄します。選択はそのまま残ります。まだ送信されません。": ["Your comment and attachment will be discarded. Selected options stay. Nothing is sent.", "Se descartarán el comentario y el adjunto. Las opciones siguen. No se envía nada.", "O comentário e o anexo serão descartados. As opções permanecem. Nada é enviado.", "Le commentaire et la pièce jointe seront abandonnés. Les options restent. Rien n’est envoyé.", "Kommentar und Anhang werden verworfen. Die Auswahl bleibt. Nichts wird gesendet.", "코멘트와 첨부는 버려집니다. 선택은 유지됩니다. 아직 전송되지 않습니다.", "将丢弃评论和附件，已选项保留，不会发送任何内容。", "Комментарий и вложение будут удалены. Выбранные варианты сохранятся. Ничего не отправляется.", "將丟棄評論和附件，已選項保留，不會傳送任何內容。"],
  "破棄して切り替える": ["Discard and switch", "Descartar y cambiar", "Descartar e mudar", "Abandonner et changer", "Verwerfen und wechseln", "버리고 전환", "放弃并切换", "Удалить и переключить", "放棄並切換"],
  "下書きで保留": ["Keep as draft", "Guardar como borrador", "Guardar como rascunho", "Garder en brouillon", "Als Entwurf behalten", "초안으로 보관", "保存为草稿", "Оставить как черновик", "儲存為草稿"],
  "この確認の対象": ["What to check", "Qué revisar", "O que verificar", "Élément à vérifier", "Prüfgegenstand", "확인 대상", "确认对象", "Что проверить", "確認物件"],
  "{scope}のみ": ["Only {scope}", "Solo {scope}", "Somente {scope}", "Uniquement {scope}", "Nur {scope}", "{scope}만", "仅 {scope}", "Только {scope}", "僅 {scope}"],
  "承認": ["Approve", "Aprobar", "Aprovar", "Approuver", "Freigeben", "승인", "批准", "Одобрить", "批准"],
  "修正依頼": ["Request changes", "Pedir cambios", "Solicitar alterações", "Demander des modifications", "Änderungen anfragen", "수정 요청", "请求修改", "Запросить изменения", "請求修改"],
  "複数選択（{min}〜{max}件）": ["Multiple choice ({min}–{max})", "Selección múltiple ({min}–{max})", "Escolha múltipla ({min}–{max})", "Choix multiple ({min}–{max})", "Mehrfachauswahl ({min}–{max})", "복수 선택({min}~{max}개)", "多选（{min}～{max}项）", "Несколько вариантов ({min}–{max})", "多選（{min}～{max}項）"]
};

export function reviewTx(ja: string, vars: Readonly<Record<string, string | number>> = {}): string {
  const locale = getLocale();
  const index = ORDER.indexOf(locale as (typeof ORDER)[number]);
  const base = COPY[ja];
  const own = REVIEW_COPY[ja];
  const row = own ?? base;
  const text = index < 0 ? ja : row?.[index] ?? row?.[0] ?? ja;
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}
