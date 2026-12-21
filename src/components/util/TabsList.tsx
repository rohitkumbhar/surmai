import { Tabs } from '@mantine/core';

import classes from '@src/components/util/TabsList.module.css';

export interface TabData {
  key: string;
  value: string;
  /** A count or total shown after the label, such as the number of entries */
  count?: string | number;
}

/**
 * The tabs of a page as one segmented strip. On a narrow screen the strip
 * scrolls sideways, so every tab stays one tap away.
 */
export const TabsList = ({ tabs }: { tabs: TabData[]; activeTab?: string; changeTabFn?: (name: string) => void }) => {
  return (
    <Tabs.List>
      {tabs.map((tab) => {
        return (
          <Tabs.Tab
            key={tab.key}
            value={tab.key}
            rightSection={
              tab.count !== undefined && tab.count !== '' ? (
                <span className={classes.count}>{tab.count}</span>
              ) : undefined
            }
          >
            {tab.value}
          </Tabs.Tab>
        );
      })}
    </Tabs.List>
  );
};
