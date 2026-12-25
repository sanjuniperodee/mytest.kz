/** Attributes of the answer options in the exam WebView, and the script that marks the chosen ones. */

export const optionListAttributes = (isMultiple: boolean, label: string) =>
  `role="${isMultiple ? "group" : "radiogroup"}" aria-label="${label}"`

export const optionRowAttributes = (isMultiple: boolean) =>
  `role="${isMultiple ? "checkbox" : "radio"}" aria-checked="false" tabindex="0"`

/** Runs inside the page: changing the HTML instead would reload the WebView on every tap. */
export const selectionScript = (selectedIds: readonly string[]) => `(function(){
  var ids = ${JSON.stringify(selectedIds)};
  document.querySelectorAll('.exam-opt-row').forEach(function(row){
    var isOn = ids.indexOf(row.getAttribute('data-opt-id')) !== -1;
    row.classList.toggle('exam-opt-on', isOn);
    row.setAttribute('aria-checked', isOn ? 'true' : 'false');
  });
  true;
})();`
