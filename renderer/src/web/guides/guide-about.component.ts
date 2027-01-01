import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { TWITCH_PATH, YOUTUBE_PATH } from '../ui/brand-paths';
import { IconComponent } from '../ui/icon.component';
import { GuideMarksComponent } from './guide-marks.component';
import { GuidesState } from './guides.state';

@Component({
  selector: 'app-guide-about',
  imports: [TPipe, IconComponent, GuideMarksComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guide-about.component.html',
  styleUrls: ['./shared.scss', './guide-about.component.scss'],
})
export class GuideAboutComponent {
  protected readonly state = inject(GuidesState);
  protected readonly youtubePath = YOUTUBE_PATH;
  protected readonly twitchPath = TWITCH_PATH;
}
