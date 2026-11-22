import { registerRenderer } from './registry';
import {
  renderCheckbox,
  renderDatePicker,
  renderDecimalInput,
  renderIntegerInput,
  renderRadioGroup,
  renderSelect,
  renderTextArea,
  renderTextInput,
  renderTimePicker
} from './inputs';
import { renderCollapsibleSection, renderSection, renderTab } from './containers';
import { renderFormLink } from './formLink';
import { renderTable } from './table';

export { renderNode } from './registry';

registerRenderer('TextInput', renderTextInput);
registerRenderer('TextArea', renderTextArea);
registerRenderer('IntegerInput', renderIntegerInput);
registerRenderer('DecimalInput', renderDecimalInput);
registerRenderer('Checkbox', renderCheckbox);
registerRenderer('DatePicker', renderDatePicker);
registerRenderer('TimePicker', renderTimePicker);
registerRenderer('Select', renderSelect);
registerRenderer('RadioGroup', renderRadioGroup);
registerRenderer('Section', renderSection);
registerRenderer('CollapsibleSection', renderCollapsibleSection);
registerRenderer('Tab', renderTab);
registerRenderer('FormLink', renderFormLink);
registerRenderer('Table', renderTable);
