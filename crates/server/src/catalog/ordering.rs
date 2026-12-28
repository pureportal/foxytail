use serde::Deserialize;

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SortOrder {
    Asc,
    Desc,
}

pub struct Ordering {
    pub number: String,
    pub text: &'static str,
    descending_text: bool,
}

impl Ordering {
    pub fn by_value(value: &str, order: SortOrder, text: &'static str) -> Self {
        let sign = if order == SortOrder::Desc { "-" } else { "" };
        Self {
            number: format!("coalesce({sign}({value}),'Infinity'::float8)"),
            text,
            descending_text: false,
        }
    }

    pub fn by_match(names: &str, query: &str, text: &'static str) -> Self {
        let matched = super::filters::title_match(names, query);
        Self::by_value(&format!("{matched}::float8"), SortOrder::Desc, text)
    }

    pub fn by_text(order: SortOrder, text: &'static str) -> Self {
        Self {
            number: "0::float8".into(),
            text,
            descending_text: order == SortOrder::Desc,
        }
    }

    pub fn after(&self, id: &str, number: &str, text: &str, cursor: &str) -> String {
        let (sort, value) = (&self.number, self.text);
        if self.descending_text {
            format!(
                "({sort}>{number}::float8 OR ({sort}={number}::float8 AND ({value},{id})<({text}::text,{cursor}::uuid)))"
            )
        } else {
            format!("({sort},{value},{id})>({number}::float8,{text}::text,{cursor}::uuid)")
        }
    }

    pub fn order_by(&self, id: &str) -> String {
        let direction = if self.descending_text { " DESC" } else { "" };
        format!("{},{}{direction},{id}{direction}", self.number, self.text)
    }
}
