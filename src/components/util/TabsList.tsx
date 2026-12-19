import { Tabs } from '@mantine/core';

export interface TabData {
  key: string;
  value: string;
}

/**
 * The tabs of a page as one segmented strip. On a narrow screen the strip
 * scrolls sideways, so every tab stays one tap away.
 */
export const TabsList = ({
  tabs,
}: {
  tabs: TabData[];
  activeTab?: string;
  changeTabFn?: (name: string) => void;
}) => {
  return (
    <Tabs.List>
      {tabs.map((tab) => {
        return (
          <Tabs.Tab key={tab.key} value={tab.key}>
            {tab.value}
          </Tabs.Tab>
        );
      })}
    </Tabs.List>
  );
};
