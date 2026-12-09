// Add / edit a work (a finished piece for your gallery), and its ⋯ menu.
import { api } from './api.js';
import { icon } from './icons.js';
import { esc, openModal, openMenu, toast, handleError, confirmDialog } from './ui.js';

export const KINDS = ['Digital art', 'Painting', 'Illustration', 'Photography', '3D', 'Animation', 'Film & video', 'Graphic design', 'UI/UX', 'Music', 'Writing', 'Other'];

function creditRow(c = {}) {
  const who = c.user ? '@' + c.user.handle : c.name || '';
  return `<div class="credit-row">
    <input class="input" name="c_who" placeholder="@handle or name" value="${esc(who)}" aria-label="Collaborator">
    <input class="input" name="c_role" placeholder="Role, e.g. Colourist" value="${esc(c.role || '')}" aria-label="Their role">
    <button type="button" class="icon-btn" data-rm-credit aria-label="Remove collaborator">${icon('x', 'icon-sm')}</button></div>`;
}

export function openWorkEditor(work = null, onSaved = () => {}, opts = {}) {
  const isNew = opts.isNew || !work || !work.id;
  const w = work || { title: '', kind: 'Digital art', year: String(new Date().getFullYear()), role: '', description: '', tools: '', link: '', cover_url: '', images: [], credits: [], is_public: true };
  // A type the person wrote themselves (chosen as "Other")
  const customKind = w.kind && !KINDS.includes(w.kind) ? w.kind : '';
  let cover = w.cover_url || '';
  let images = [...(w.images || [])].filter((u) => u !== cover);
  openModal({
    title: opts.title || (isNew ? 'Share your work' : 'Edit work'),
    subtitle: 'A finished piece for your gallery: made in Atelier or anywhere else, solo or with others.',
    wide: true,
    confirm: opts.confirm || (isNew ? 'Add to gallery' : 'Save changes'),
    body: `
      <div class="work-form">
        <div class="wf-cover-pick" id="wf-cover">
          ${cover ? '' : `<span class="wf-cover-empty">${icon('image')}<span>Add a cover image</span><span class="tiny muted">Optional. Without one, the card uses a gradient.</span></span>`}
          <label class="btn btn-light btn-sm wf-cover-btn">${icon('upload', 'icon-sm')} <span>${cover ? 'Change cover' : 'Upload'}</span><input type="file" accept="image/*" class="sr-only" id="wf-cover-input"></label>
        </div>
        <div class="wf-fields">
          <label class="field"><span class="label">Title</span><input class="input" name="title" maxlength="120" value="${esc(w.title)}" placeholder="e.g. Lagos After Rain" required></label>
          <div class="row gap-12">
            <label class="field grow"><span class="label">Type</span><select class="select" name="kind">${KINDS.map((k) => `<option ${k === (customKind ? 'Other' : w.kind) ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
            <label class="field" style="width:110px"><span class="label">Year</span><input class="input" name="year" maxlength="12" value="${esc(w.year || '')}"></label>
          </div>
          <label class="field" id="wf-kind-other" ${customKind || w.kind === 'Other' ? '' : 'hidden'}><span class="label">What kind of work?</span><input class="input" name="kind_other" maxlength="40" value="${esc(customKind)}" placeholder="e.g. Ceramics, Poetry, Tattoo design"></label>
          <label class="field"><span class="label">Your role</span><input class="input" name="role" maxlength="60" value="${esc(w.role || '')}" placeholder="e.g. Illustrator, Director, UI Designer"></label>
        </div>
      </div>
      <label class="field"><span class="label">About this piece</span><textarea class="textarea" name="description" rows="3" maxlength="3000" placeholder="What it is, the story behind it, how you made it">${esc(w.description || '')}</textarea></label>
      <div class="row gap-12">
        <label class="field grow"><span class="label">Tools <span class="muted">(optional)</span></span><input class="input" name="tools" maxlength="200" value="${esc(w.tools || '')}" placeholder="e.g. Procreate, Blender"></label>
        <label class="field grow"><span class="label">Link <span class="muted">(optional)</span></span><input class="input" name="link" maxlength="1000" value="${esc(w.link || '')}" placeholder="Behance, YouTube, a shop page…"></label>
      </div>
      <div class="field"><span class="label">More images <span class="muted">(optional, up to 12)</span></span>
        <div class="wf-images" id="wf-images"></div></div>
      <div class="field"><span class="label">Collaborators <span class="muted">(leave empty if it was solo)</span></span>
        <div id="wf-credits">${(w.credits || []).map(creditRow).join('')}</div>
        <button type="button" class="btn btn-ghost btn-sm" id="wf-add-credit">${icon('userPlus', 'icon-sm')} Add collaborator</button>
        <p class="tiny muted mt-8">Use an @handle to link someone on Atelier; the work shows on their profile too. Anyone else, just type their name.</p></div>
      <label class="row gap-8 small"><input type="checkbox" name="is_public" ${w.is_public !== false ? 'checked' : ''}> Show in the public Gallery and on my profile</label>`,
    onOpen: (el) => {
      const kindSel = el.querySelector('[name=kind]');
      const kindOther = el.querySelector('#wf-kind-other');
      kindSel.addEventListener('change', () => {
        kindOther.hidden = kindSel.value !== 'Other';
        if (!kindOther.hidden) kindOther.querySelector('input').focus();
      });
      const pick = el.querySelector('#wf-cover');
      const paintCover = () => {
        pick.style.backgroundImage = cover ? `url('${cover}')` : '';
        pick.classList.toggle('has', !!cover);
        const empty = pick.querySelector('.wf-cover-empty');
        if (empty) empty.hidden = !!cover;
        pick.querySelector('.wf-cover-btn span').textContent = cover ? 'Change cover' : 'Upload';
      };
      paintCover();
      el.querySelector('#wf-cover-input').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          pick.classList.add('busy');
          cover = (await api.upload(f)).url;
          paintCover();
        } catch (err) {
          handleError(err);
        } finally {
          pick.classList.remove('busy');
        }
      });
      const box = el.querySelector('#wf-images');
      const paintImages = () => {
        box.innerHTML =
          images.map((u, i) => `<span class="wf-img" style="background-image:url('${esc(u)}')"><button type="button" data-rm-img="${i}" aria-label="Remove image">${icon('x', 'icon-sm')}</button></span>`).join('') +
          (images.length < 12 ? `<label class="wf-img-add">${icon('plus')}<input type="file" accept="image/*" multiple class="sr-only" id="wf-img-input"></label>` : '');
        box.querySelectorAll('[data-rm-img]').forEach((b) =>
          b.addEventListener('click', () => {
            images.splice(+b.dataset.rmImg, 1);
            paintImages();
          })
        );
        box.querySelector('#wf-img-input')?.addEventListener('change', async (e) => {
          for (const f of [...e.target.files].slice(0, 12 - images.length)) {
            try {
              images.push((await api.upload(f)).url);
              paintImages();
            } catch (err) {
              handleError(err);
            }
          }
        });
      };
      paintImages();
      const credits = el.querySelector('#wf-credits');
      el.querySelector('#wf-add-credit').addEventListener('click', () => {
        credits.insertAdjacentHTML('beforeend', creditRow());
        credits.lastElementChild.querySelector('input').focus();
      });
      credits.addEventListener('click', (e) => e.target.closest('[data-rm-credit]')?.closest('.credit-row').remove());
    },
    onConfirm: async (el, f) => {
      const creditsOut = [...el.querySelectorAll('.credit-row')]
        .map((r) => {
          const who = r.querySelector('[name=c_who]').value.trim();
          const role = r.querySelector('[name=c_role]').value.trim();
          if (!who) return null;
          return who.startsWith('@') ? { handle: who.slice(1), role } : { name: who, role };
        })
        .filter(Boolean);
      const body = {
        title: f.title.value,
        kind: f.kind.value === 'Other' ? f.kind_other.value.trim() || 'Other' : f.kind.value,
        year: f.year.value,
        role: f.role.value,
        description: f.description.value,
        tools: f.tools.value,
        link: f.link.value,
        cover_url: cover,
        images,
        credits: creditsOut,
        is_public: f.is_public.checked,
      };
      const { work: saved } = isNew ? await api.post('/works', body) : await api.patch(`/works/${work.id}`, body);
      if (!opts.confirm) toast(isNew ? 'Added to your gallery' : 'Work updated');
      onSaved(saved);
    },
  });
}

export function openWorkMenu(anchor, workId, onChange) {
  openMenu(anchor, [
    {
      label: 'Edit',
      icon: 'edit',
      onClick: async () => {
        try {
          const { work } = await api.get(`/works/${workId}`);
          openWorkEditor(work, onChange);
        } catch (e) {
          handleError(e);
        }
      },
    },
    {
      label: 'Delete',
      icon: 'trash',
      danger: true,
      onClick: async () => {
        if (!(await confirmDialog('Delete this work?', 'It will be removed from your gallery and anyone credited on it.'))) return;
        try {
          await api.del(`/works/${workId}`);
          toast('Work deleted');
          onChange(null);
        } catch (e) {
          handleError(e);
        }
      },
    },
  ], { align: 'right' });
}
