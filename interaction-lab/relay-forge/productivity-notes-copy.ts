import { getLocale } from "../../i18n.ts";

const keys = [
  "addNote",
  "newNote",
  "noteSaved",
  "noteUnsaved",
  "noteOfflineUnsaved",
  "noteOfflineSaved",
  "noteSaving",
  "noteSaveFailed",
  "noteConflict",
  "noteSaveRetryDetail",
  "retrySave",
  "reloadLatest",
  "conflictTitle",
  "conflictDraftNote",
  "conflictDraftHeading",
  "conflictLatestHeading",
  "conflictCopy",
  "conflictCopied",
  "conflictCopyFailed",
  "conflictSaveAsNew",
  "conflictMerge",
  "conflictReapply",
  "conflictReapplyHint",
  "conflictDraftLabel",
  "conflictCopySuffix",
  "noteTitleRequired",
  "guardTitle",
  "guardDetail",
  "guardContinue",
  "guardSaveLeave",
  "guardDiscard",
  "guardNewNote",
] as const;

export type ProductivityNotesCopyKey = (typeof keys)[number];

const rows: Record<string, string> = {
  en: "Add note|New|Saved|Unsaved|Unsaved (offline)|Saved (offline)|Saving…|Save failed|Edit conflict|Your input is kept. Retry save to save this same text.|Retry save|Get latest|Updated in another view|Your draft is still in the fields below.|Your draft in this view|Latest note|Copy my text|Copied|Could not copy|Save as another note|Edit both together|Reapply to latest|Starts from the latest version. Saving replaces the other changes with your text.|My draft|(copy)|Enter a title.|Discard unsaved changes?|Moving away without saving “{title}” discards what you typed.|Keep editing|Save and move|Discard|New note",
  ja: "ノートを追加|新規|保存済み|未保存|未保存（オフライン）|保存済み（オフライン）|保存中…|保存失敗|変更の競合|入力は保持しています。「保存を再試行」で同じ文章を保存します。|保存を再試行|最新を取得|別の画面で更新されました|下の入力欄に、あなたの編集内容が残っています。|この画面の下書き|最新のメモ|自分の文をコピー|コピーしました|コピーできませんでした|別のメモとして保存|両方を並べて編集|最新版へ再適用|最新版を土台にし、保存すると相手の変更が自分の文に置き換わります。|自分の下書き|（別稿）|タイトルを入力してください。|保存していない変更を破棄しますか？|「{title}」の変更を保存せずに移動すると、入力した内容が消えます。|編集を続ける|保存して移動|破棄する|新しいメモ",
  de: "Notiz hinzufügen|Neu|Gespeichert|Ungespeichert|Ungespeichert (offline)|Gespeichert (offline)|Wird gespeichert…|Speichern fehlgeschlagen|Bearbeitungskonflikt|Deine Eingabe bleibt erhalten. Mit „Speichern erneut versuchen“ wird derselbe Text gespeichert.|Speichern erneut versuchen|Aktuelles laden|In einer anderen Ansicht aktualisiert|Dein Entwurf steht noch in den Feldern unten.|Dein Entwurf in dieser Ansicht|Aktuellste Notiz|Meinen Text kopieren|Kopiert|Kopieren fehlgeschlagen|Als andere Notiz speichern|Beides zusammen bearbeiten|Auf neuesten Stand anwenden|Grundlage ist die aktuelle Fassung. Beim Speichern ersetzen deine Angaben die anderen Änderungen.|Mein Entwurf|(Kopie)|Gib einen Titel ein.|Ungespeicherte Änderungen verwerfen?|Wenn du „{title}“ ohne Speichern verlässt, gehen deine Eingaben verloren.|Weiter bearbeiten|Speichern und wechseln|Verwerfen|Neue Notiz",
  es: "Añadir nota|Nueva|Guardado|Sin guardar|Sin guardar (sin conexión)|Guardado (sin conexión)|Guardando…|Error al guardar|Conflicto de edición|Se conserva tu entrada. Usa «Reintentar guardado» para guardar este mismo texto.|Reintentar guardado|Obtener lo último|Se actualizó en otra vista|Tu borrador sigue en los campos de abajo.|Tu borrador en esta vista|Nota más reciente|Copiar mi texto|Copiado|No se pudo copiar|Guardar como otra nota|Editar ambos juntos|Reaplicar a la última versión|Parte de la última versión. Al guardar, tu texto sustituirá los otros cambios.|Mi borrador|(copia)|Escribe un título.|¿Descartar los cambios sin guardar?|Si sales sin guardar «{title}», se perderá lo que escribiste.|Seguir editando|Guardar y salir|Descartar|Nota nueva",
  "pt-BR": "Adicionar nota|Nova|Salvo|Não salvo|Não salvo (offline)|Salvo (offline)|Salvando…|Falha ao salvar|Conflito de edição|Seu texto foi mantido. Use “Tentar salvar novamente” para salvar exatamente esse texto.|Tentar salvar novamente|Obter o mais recente|Atualizado em outra visualização|Seu rascunho ainda está nos campos abaixo.|Seu rascunho nesta visualização|Nota mais recente|Copiar meu texto|Copiado|Não foi possível copiar|Salvar como outra nota|Editar os dois juntos|Reaplicar à versão mais recente|Parte da versão mais recente. Ao salvar, seu texto substitui as outras alterações.|Meu rascunho|(cópia)|Digite um título.|Descartar alterações não salvas?|Sair sem salvar “{title}” apaga o que você digitou.|Continuar editando|Salvar e sair|Descartar|Nova nota",
  fr: "Ajouter une note|Nouvelle|Enregistrée|Non enregistrée|Non enregistrée (hors ligne)|Enregistrée (hors ligne)|Enregistrement…|Échec de l’enregistrement|Conflit de modification|Votre saisie est conservée. Utilisez « Réessayer l’enregistrement » pour enregistrer ce même texte.|Réessayer l’enregistrement|Récupérer la dernière version|Mis à jour dans une autre vue|Votre brouillon est toujours dans les champs ci-dessous.|Votre brouillon dans cette vue|Note la plus récente|Copier mon texte|Copié|Impossible de copier|Enregistrer comme autre note|Modifier les deux ensemble|Réappliquer à la dernière version|S’appuie sur la dernière version. L’enregistrement remplace les autres modifications par votre texte.|Mon brouillon|(copie)|Saisissez un titre.|Abandonner les modifications non enregistrées ?|Quitter sans enregistrer « {title} » perdra votre saisie.|Continuer à modifier|Enregistrer et quitter|Abandonner|Nouvelle note",
  ko: "노트 추가|새 노트|저장됨|저장 안 됨|저장 안 됨(오프라인)|저장됨(오프라인)|저장 중…|저장 실패|편집 충돌|입력한 내용은 유지됩니다. ‘저장 다시 시도’로 같은 글을 저장할 수 있어요.|저장 다시 시도|최신 불러오기|다른 화면에서 업데이트됨|아래 입력란에 작성한 내용이 남아 있습니다.|이 화면의 초안|최신 노트|내 글 복사|복사됨|복사하지 못했습니다|다른 노트로 저장|두 내용 함께 편집|최신 버전에 다시 적용|최신 버전을 바탕으로 합니다. 저장하면 다른 변경 사항이 내 글로 바뀝니다.|내 초안|(사본)|제목을 입력하세요.|저장하지 않은 변경 사항을 버릴까요?|저장하지 않고 “{title}”을(를) 떠나면 입력한 내용이 사라집니다.|계속 편집|저장하고 이동|버리기|새 노트",
  "zh-Hans": "添加笔记|新建|已保存|未保存|未保存（离线）|已保存（离线）|正在保存…|保存失败|编辑冲突|已保留你的输入。使用“重试保存”保存这段相同的文字。|重试保存|获取最新|已在其他视图更新|下方输入框仍保留你的草稿。|此视图的草稿|最新笔记|复制我的文字|已复制|无法复制|另存为新笔记|同时编辑两份内容|重新应用到最新版|基于最新版本，保存时你的文字会替换对方的变化。|我的草稿|（副本）|请输入标题。|放弃未保存的更改？|不保存就离开“{title}”会丢失输入的内容。|继续编辑|保存并离开|放弃|新笔记",
  "zh-Hant": "新增筆記|新建|已儲存|未儲存|未儲存（離線）|已儲存（離線）|正在儲存…|儲存失敗|編輯衝突|已保留你的輸入。使用“重試儲存”儲存這段相同的文字。|重試儲存|獲取最新|已在其他檢視更新|下方輸入框仍保留你的草稿。|此檢視的草稿|最新筆記|複製我的文字|已複製|無法複製|另存為新筆記|同時編輯兩份內容|重新應用到最新版|基於最新版本，儲存時你的文字會替換對方的變化。|我的草稿|（副本）|請輸入標題。|放棄未儲存的更改？|不儲存就離開“{title}”會丟失輸入的內容。|繼續編輯|儲存並離開|放棄|新筆記",
  ru: "Добавить заметку|Новая|Сохранено|Не сохранено|Не сохранено (офлайн)|Сохранено (офлайн)|Сохранение…|Не удалось сохранить|Конфликт изменений|Ваш ввод сохранён. Нажмите «Повторить сохранение», чтобы сохранить этот же текст.|Повторить сохранение|Получить актуальное|Обновлено в другом окне|Ваш черновик всё ещё в полях ниже.|Ваш черновик в этом окне|Самая свежая заметка|Копировать мой текст|Скопировано|Не удалось скопировать|Сохранить как другую заметку|Редактировать обе версии вместе|Применить заново к актуальной|Основа — свежая версия. При сохранении ваш текст заменит чужие изменения.|Мой черновик|(копия)|Введите название.|Отменить несохранённые изменения?|Если уйти без сохранения «{title}», введённый текст пропадёт.|Продолжить редактирование|Сохранить и перейти|Отменить изменения|Новая заметка",
};

export const productivityNotesTranslations = Object.fromEntries(
  Object.entries(rows).map(([locale, row]) => {
    const values = row.split("|");
    if (values.length !== keys.length) throw new Error(`Invalid productivity notes copy: ${locale}`);
    return [locale, Object.fromEntries(keys.map((key, index) => [key, values[index]!]))];
  }),
) as Record<string, Record<ProductivityNotesCopyKey, string>>;

export function notesText(key: ProductivityNotesCopyKey): string {
  return (productivityNotesTranslations[getLocale()] ?? productivityNotesTranslations.en)![key];
}
