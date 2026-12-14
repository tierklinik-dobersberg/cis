import { DatePipe } from '@angular/common';
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { PartialMessage } from '@bufbuild/protobuf';
import { ConnectError } from '@connectrpc/connect';
import { injectOrthancClient } from '@tierklinik-dobersberg/angular/connect';
import { LayoutService } from '@tierklinik-dobersberg/angular/layout';
import { ToDatePipe } from '@tierklinik-dobersberg/angular/pipes';
import { HlmTableModule } from '@tierklinik-dobersberg/angular/table';
import {
  ListStudiesRequest,
  ListStudiesResponse,
  Study,
} from '@tierklinik-dobersberg/apis/orthanc_bridge/v1';
import { toast } from 'ngx-sonner';
import { debounceTime, filter, interval, merge, startWith, tap } from 'rxjs';
import { StudyService } from 'src/app/features/dicom/study.service';
import { DicomImageUrlPipe } from 'src/app/pipes/dicom-instance-preview.pipe';
import { DicomInstancesPipe } from 'src/app/pipes/dicom-instances.pipe';
import { toProtoDate } from 'src/app/utils/date';
import { injectStoredProfile } from 'src/app/utils/inject-helpers';

interface PreviewURL {
  url: string;
  uid: string;
}

class StudyModel extends Study {
  constructor(study: PartialMessage<Study>) {
    super(study);

    this.ownerName = this.ownerName.replaceAll(', ERROR', '');
  }
}

@Component({
  selector: 'app-dicom-list',
  standalone: true,
  templateUrl: './dicom-list.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block h-full',
  },
  imports: [
    HlmTableModule,
    ToDatePipe,
    DatePipe,
    DicomImageUrlPipe,
    DicomInstancesPipe,
  ],
})
export class DicomListComponent {
  public readonly dateRange = input<[Date, Date] | null>(null);
  public readonly patientName = input<string | null>(null);
  public readonly ownerName = input<string | null>(null);
  public readonly modalities = input<string[]>([])
  public readonly pagination = input<{ page: number; size: number } | null>(
    null
  );
  public readonly limit = input<number>(3);

  private readonly client = injectOrthancClient();
  protected readonly studyService = inject(StudyService);
  protected readonly studies = signal<StudyModel[]>([]);
  protected readonly layout = inject(LayoutService);

  // when set, only recent studies will be loaded.
  public readonly onlyRecent = input(false, { transform: booleanAttribute });

  constructor() {
    const currentUser = injectStoredProfile();
    let abrt: AbortController | null = null;

    // Loads the studies, aborting a previous request. Aborted requests are
    // ignored (no error toast, no update) so an older response can never
    // replace the result of a newer request.
    const load = (fn: (signal: AbortSignal) => Promise<ListStudiesResponse>) => {
      if (abrt) {
        abrt.abort();
      }

      const ctrl = new AbortController();
      abrt = ctrl;

      fn(ctrl.signal)
        .catch(err => {
          if (ctrl.signal.aborted) {
            return null;
          }

          toast.error('DICOM Studies failed to load', {
            description: ConnectError.from(err).message,
          });

          return new ListStudiesResponse();
        })
        .then(response => {
          if (!response || ctrl.signal.aborted) {
            return;
          }

          this.studies.set(
            (response.studies || []).map(study => new StudyModel(study))
          );
        })
        .finally(() => {
          if (abrt === ctrl) {
            abrt = null;
          }
        });
    };

    merge(
      interval(5 * 60 * 1000),
      this.studyService.instanceReceived,
      toObservable(currentUser),
      toObservable(this.dateRange),
      toObservable(this.patientName),
      toObservable(this.ownerName),
      toObservable(this.onlyRecent),
      toObservable(this.modalities)
    )
      .pipe(
        tap(() => console.log('study reload triggered')),
        startWith(0),
        takeUntilDestroyed(),
        debounceTime(10),
        filter(() => !!currentUser())
      )
      .subscribe(event => {
        const recent = this.onlyRecent();

        if (!recent) {
          const req: PartialMessage<ListStudiesRequest> = {
            enableFuzzyMatching: true,
          };

          const range = this.dateRange();
          if (range) {
            const [from, to] = range;

            req.dateRange = {
              from: toProtoDate(from),
              to: toProtoDate(to),
            };
          }

          const patientName = this.patientName();
          if (patientName) {
            req.patientName = `*${patientName}*`;
          }

          const ownerName = this.ownerName();
          if (ownerName) {
            req.ownerName = `*${ownerName}*`;
          }

          const modalities = this.modalities();
          if (modalities?.length) {
            req.filterTags = [
              {
                tag: 'ModalitiesInStudy',
                value: modalities,
              }
            ]
          }

          const pagination = this.pagination();
          if (pagination) {
            req.pagination = {
              kind: {
                case: 'page',
                value: pagination.page,
              },
              pageSize: pagination.size,
            };
          }

          load(signal => this.client.listStudies(req, { signal }));
        } else {
          load(signal => this.client.listRecentStudies({}, { signal }));
        }
      });
  }
}
