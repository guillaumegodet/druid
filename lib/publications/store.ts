// Publications side of the storage (docs/decisions/0001-postgresql-seul-stockage.md): the news items of the
// newsletter and the axis reviews of a structure, read through this store, kept apart from the DirectoryRepository.
// PostgreSQL implementation: lib/publications/pg.ts (the Grist one was removed,
// docs/decisions/0001-postgresql-seul-stockage.md).
import type { NewsletterItem, NewsletterNewItem } from './newsletter';
import type { AxisReview, AxisReviewInput } from './axisReviews';

export interface PublicationsStore {
  /** News items of a structure, most recent first. */
  newsletter(slug: string): Promise<NewsletterItem[]>;
  /** Structure (`slug`) of a news item, null when the item does not exist (lot 2 f: scope of a write). */
  newsletterSlugOf(id: number): Promise<string | null>;
  /** Editorial fields of a news item (status, brief, validation); `actor` signs the write in the audit log. */
  updateNewsletterItem(id: number, fields: Partial<Record<NewsletterEditableField, string>>, actor?: string): Promise<void>;
  /** OpenAlex works that already have a news item for the structure (any status): never generated again. */
  newsletterWorkIds(slug: string): Promise<Set<string>>;
  /** Records a generated news item; returns its id. */
  addNewsletterItem(item: NewsletterNewItem, actor?: string): Promise<number | null>;
  /** Axis reviews of a structure (curation of the automatic classification, docs/domaines/tableau-de-bord.md), most
   * recent first. */
  axisReviews(slug: string): Promise<AxisReview[]>;
  /** Records (or replaces) the review of `actor` on a publication; one review per publication and structure. */
  saveAxisReview(slug: string, input: AxisReviewInput, actor: string): Promise<AxisReview>;
  /** Removes a review; false when there was none. */
  deleteAxisReview(slug: string, workKey: string, actor: string): Promise<boolean>;
}

/** Fields of a news item the editorial workflow writes (NewsletterPanel). */
export const NEWSLETTER_EDITABLE_FIELDS = ['statut', 'accroche', 'resume', 'valide_le', 'valide_par'] as const;
export type NewsletterEditableField = typeof NEWSLETTER_EDITABLE_FIELDS[number];
