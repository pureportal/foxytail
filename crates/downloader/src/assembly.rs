use crate::yenc::Part;
use anyhow::{Result, ensure};
use std::{collections::BTreeMap, path::PathBuf};
use tokio::{
    fs::File,
    io::{AsyncSeekExt, AsyncWriteExt},
};

pub(crate) struct Assembled {
    pub name: String,
    pub complete: bool,
    pub total: u64,
}

pub(crate) struct FileAssembly {
    partial: PathBuf,
    output: Option<File>,
    total: Option<u64>,
    first_article: Option<(u64, String)>,
    ranges: BTreeMap<u64, u64>,
    expected: usize,
    settled: usize,
    unflushed: u64,
    pub first_error: Option<String>,
}

impl FileAssembly {
    pub fn new(partial: PathBuf, expected: usize) -> Self {
        Self {
            partial,
            output: None,
            total: None,
            first_article: None,
            ranges: BTreeMap::new(),
            expected,
            settled: 0,
            unflushed: 0,
            first_error: None,
        }
    }

    pub fn settled(&self) -> bool {
        self.settled >= self.expected
    }

    pub fn fail(&mut self, error: String) {
        self.settled += 1;
        self.first_error.get_or_insert(error);
    }

    pub async fn write(&mut self, part: &Part) -> Result<()> {
        self.settled += 1;
        let output = match &mut self.output {
            Some(output) => {
                ensure!(
                    self.total == Some(part.total),
                    "Article file sizes disagree"
                );
                output
            }
            None => {
                let output = File::create(&self.partial).await?;
                output.set_len(part.total).await?;
                self.total = Some(part.total);
                self.output.insert(output)
            }
        };
        if self
            .first_article
            .as_ref()
            .is_none_or(|(begin, _)| part.begin < *begin)
        {
            self.first_article = Some((part.begin, part.name.clone()));
        }
        ensure!(
            self.ranges.insert(part.begin, part.end).is_none(),
            "Overlapping article ranges"
        );
        output
            .seek(std::io::SeekFrom::Start(part.begin - 1))
            .await?;
        output.write_all(&part.data).await?;
        self.unflushed += part.data.len() as u64;
        if self.unflushed >= crate::WRITE_FLUSH_BYTES {
            output.sync_data().await?;
            self.unflushed = 0;
        }
        Ok(())
    }

    pub async fn finish(self, subject_name: Option<String>) -> Result<Option<Assembled>> {
        let (Some(mut output), Some(total), Some((_, article_name))) =
            (self.output, self.total, self.first_article)
        else {
            return Ok(None);
        };
        let name = subject_name.unwrap_or(article_name);
        crate::manifest::safe_filename(&name)?;
        let mut complete = self.ranges.len() == self.expected;
        let mut next = 1;
        for (begin, end) in self.ranges {
            ensure!(begin >= next, "Overlapping file ranges");
            complete &= begin == next;
            next = end + 1;
        }
        complete &= next == total + 1;
        output.flush().await?;
        output.sync_all().await?;
        Ok(Some(Assembled {
            name,
            complete,
            total,
        }))
    }
}
