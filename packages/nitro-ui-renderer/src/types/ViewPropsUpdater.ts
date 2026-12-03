import type { ContainerView } from "../specs/ContainerView.nitro";
import type { Label } from "../specs/Label.nitro";
import type { SharedViewProps, ViewProps } from "../components/View";
import type { TextHostProps } from "../components/Text";
import type { ScrollView } from "../specs/ScrollView.nitro";
import type { ScrollViewContent } from "../specs/ScrollViewContent.nitro";
import type { ScrollViewProps } from "../components/ScrollView";
import type { ScrollViewContentProps } from "../components/ScrollViewContent";
import type { ImageProps } from "../components/Image/Image";
import type { ImageView } from "../specs/Image/ImageView.nitro";
import type { TextInput } from "../specs/TextInput/TextInput.nitro";
import type { TextInputHostProps } from "../components/TextInput/TextInputHost";
import type { ListView } from "../specs/ListView.nitro";
import type { ListHostProps } from "../components/List/ListHost";
import type { MaskedView } from "../specs/MaskedView.nitro";

/** Each host name determines its native view and _public_ props. */
export interface ViewDefinitionMap {
  View: { view: ContainerView; props: ViewProps };
  MaskedView: { view: MaskedView; props: SharedViewProps };
  Text: { view: Label; props: TextHostProps };
  ScrollView: { view: ScrollView; props: ScrollViewProps };
  ScrollViewContent: { view: ScrollViewContent; props: ScrollViewContentProps };
  Image: { view: ImageView; props: ImageProps };
  TextInput: { view: TextInput; props: TextInputHostProps };
  ListView: { view: ListView; props: ListHostProps };
}

export type ViewPropsMap = {
  [Type in keyof ViewDefinitionMap]: ViewDefinitionMap[Type]["props"];
};

export type ViewPropsUpdateArgs = {
  [K in keyof ViewPropsMap]: [
    view: ViewDefinitionMap[K]["view"],
    type: K,
    props: ViewPropsMap[K],
  ];
}[keyof ViewPropsMap];

export type ViewPropsUpdater = (...args: ViewPropsUpdateArgs) => void;
