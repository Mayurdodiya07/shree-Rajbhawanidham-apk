import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import Modal from '../ui/Modal';
import { Spinner } from '../ui';
import { FieldRenderer, buildInitialValues, buildPayload, clearOptionCache, validate } from './FormFields';

/**
 * Create / edit modal driven by a field config.
 * props: endpoint, fields, row (null => create), title, onSaved(saved), size, transform(payload, values)
 */
export default function ResourceForm({ open, onClose, endpoint, fields: baseFields, row, title, onSaved, size = 'md', transform, extraPayload }) {
  const { t } = useTranslation();
  const isEdit = Boolean(row?._id);
  const fields = baseFields.map((f) => (f.requiredCreate ? { ...f, required: !isEdit } : f));
  const [values, setValues] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setValues(buildInitialValues(fields, row));
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, row]);

  const submit = async (e) => {
    e?.preventDefault();
    const errs = validate(fields, values, t);
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast.error(Object.values(errs)[0]);
      return;
    }
    let payload = { ...buildPayload(fields, values), ...(extraPayload || {}) };
    if (transform) payload = transform(payload, values);
    setSaving(true);
    try {
      const res = isEdit ? await api.put(`${endpoint}/${row._id}`, payload) : await api.post(endpoint, payload);
      toast.success(t('common.saved'));
      clearOptionCache();
      onSaved?.(res.data.data);
      onClose();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const visible = fields.filter((f) => !f.visible || f.visible(values));

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      size={size}
      title={title}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="resource-form" className="btn btn-primary" disabled={saving}>
            {saving && <Spinner className="h-4 w-4" />}
            {saving ? t('common.saving') : t('common.save')}
          </button>
        </>
      }
    >
      <form id="resource-form" onSubmit={submit} noValidate className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
        {visible.map((f) => (
          <FieldRenderer key={f.name || f.labelKey} field={f} values={values} setValues={setValues} error={errors[f.name]} isEdit={isEdit} />
        ))}
      </form>
    </Modal>
  );
}
